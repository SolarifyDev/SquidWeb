import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeftOutlined, HomeOutlined } from '@ant-design/icons'

function NotFound() {
  const navigate = useNavigate()

  return (
    <div className="min-h-[70vh] w-full flex flex-col items-center justify-center px-6 py-16 text-center animate-fade-in">
      <div className="inline-flex items-center justify-center rounded-full bg-slate-900/[0.05] px-3.5 py-1 text-[12px] font-semibold tracking-[0.06em] text-slate-500 mb-5">
        404
      </div>
      <h1 className="m-0 text-[26px] font-semibold tracking-[-0.025em] text-slate-900">
        Page not found
      </h1>
      <p className="mt-2.5 mb-0 max-w-[380px] text-[14px] leading-relaxed text-slate-500">
        The page you’re looking for doesn’t exist or may have been moved.
      </p>
      <div className="mt-7 flex items-center gap-2.5">
        <button type="button" className="sq-btn sq-btn-neutral" onClick={() => navigate(-1)}>
          <ArrowLeftOutlined />Go back
        </button>
        <Link to="/Spaces-1/projects" className="sq-btn sq-btn-primary no-underline hover:no-underline">
          <HomeOutlined />Back to Projects
        </Link>
      </div>
    </div>
  )
}

export default NotFound
