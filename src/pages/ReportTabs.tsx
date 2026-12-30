import { NavLink } from 'react-router-dom';

export function ReportTabs() {
  return (
    <nav aria-label="Reports" className="no-print mt-b">
      <div className="seg">
        <NavLink to="/reports/eod" className={({ isActive }) => (isActive ? 'tab active' : 'tab')}>
          EOD and week
        </NavLink>
        <NavLink to="/reports/leadership" className={({ isActive }) => (isActive ? 'tab active' : 'tab')}>
          Leadership report
        </NavLink>
      </div>
    </nav>
  );
}
