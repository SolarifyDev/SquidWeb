import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { FIRST_ROWS } from 'components/ui/useGradualRows';
import { VariableDto, VariableScopeType, VariableType } from 'pages/apis/variableSet';
import { VariablesTable } from './VariablesTable';
import { ScopeDimension } from './variableModel';
import { useVariablesEditing } from './useVariablesEditing';

const drawn = vi.hoisted(() => [] as number[]);

// Every drawn row draws its value cell once, so this counts row renders.
vi.mock('./VariableValueCell', async (importOriginal) => {
  const { default: ValueCell } = await importOriginal<typeof import('./VariableValueCell')>();
  return { default: (props: Parameters<typeof ValueCell>[0]) => { drawn.push(props.variable.id); return <ValueCell {...props} />; } };
});

const DIMENSIONS: ScopeDimension[] = [{ type: VariableScopeType.Environment, label: 'Environments', placeholder: 'Any environment', options: [{ value: '1', label: 'Production' }] }];

function variable(id: number, name = `Var.${id}`): VariableDto {
  return { id, variableSetId: 7, name, value: `value ${id}`, description: '', type: VariableType.String, isSensitive: false, sortOrder: id, lastModifiedOn: null, lastModifiedBy: '', scopes: [] };
}

function Table({ variables }: { variables: VariableDto[] }) {
  const editing = useVariablesEditing(7);
  const { reset } = editing;

  useEffect(() => reset(variables), [reset, variables]);

  return <VariablesTable editing={editing} dimensions={DIMENSIONS} scopeOptionsLoading={false} loading={false} />;
}

const rowOf = (name: string) => screen.getByDisplayValue(name).closest<HTMLElement>('.sq-var-row')!;

describe('VariablesTable', () => {
  it('redraws only the row that is edited', () => {
    render(<Table variables={[variable(1), variable(2), variable(3, 'Shared'), variable(4, 'Shared')]} />);
    drawn.length = 0;

    fireEvent.change(screen.getByDisplayValue('Var.1'), { target: { value: 'Var.1x' } });

    expect(screen.getByDisplayValue('Var.1x')).toBeInTheDocument();
    expect(drawn.filter((id) => id > 1)).toEqual([]);
  });

  it('shows a long set a screen at a time, then whole', async () => {
    const total = FIRST_ROWS * 2;
    render(<Table variables={Array.from({ length: total }, (_, index) => variable(index + 1))} />);

    expect(screen.getAllByDisplayValue(/^Var\./)).toHaveLength(FIRST_ROWS);
    await waitFor(() => expect(screen.getAllByDisplayValue(/^Var\./)).toHaveLength(total));
  });

  it.each([
    ['Duplicate', '2 values'],
    ['Add scoped value', '2 values'],
    ['Delete', 'Undo'],
  ])('runs "%s" from the menu of a row', async (label, outcome) => {
    render(<Table variables={[variable(1), variable(2)]} />);

    fireEvent.click(within(rowOf('Var.1')).getByRole('button', { name: 'Variable actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: label }));

    expect(within(rowOf('Var.1')).getByText(outcome)).toBeInTheDocument();
  });

  it('keeps the focus on the button whose menu opens', async () => {
    render(<Table variables={[variable(1)]} />);
    const button = within(rowOf('Var.1')).getByRole('button', { name: 'Variable actions' });
    act(() => button.focus());

    fireEvent.click(button);
    await screen.findByRole('menuitem', { name: 'Delete' });

    expect(within(rowOf('Var.1')).getByRole('button', { name: 'Variable actions' })).toHaveFocus();
  });

  it('opens and closes the scope editor of a row', async () => {
    render(<Table variables={[variable(1)]} />);

    fireEvent.click(within(rowOf('Var.1')).getByRole('button', { name: 'Define scope' }));
    expect(await screen.findByText('Unscoped values apply everywhere. Most specific scope wins.')).toBeInTheDocument();

    fireEvent.click(within(rowOf('Var.1')).getByRole('button', { name: 'Define scope' }));
    await waitFor(() => expect(within(rowOf('Var.1')).getByRole('button', { name: 'Define scope' })).not.toHaveAttribute('data-open'));
  });
});
