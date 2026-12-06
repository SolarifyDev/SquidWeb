import React from 'react';

interface PageContainerProps {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const PageContainer: React.FC<PageContainerProps> = ({ title, actions, children, className }) => {
  return (
    <div className={`sq-page-enter mx-auto w-full max-w-[1480px] px-6 sm:px-9 py-7 ${className ?? ''}`}>
      {(title || actions) && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          {title ? (
            <h1 className="m-0 text-[24px] font-semibold tracking-[-0.025em] text-[#18181b] leading-tight">{title}</h1>
          ) : (
            <span />
          )}
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </div>
      )}
      {children}
    </div>
  );
};

export default PageContainer;
