import { Link } from 'react-router-dom';
import { PageHead } from '../ui/kit';
import { Led } from '../ui/Led';

export function NotFound() {
  return (
    <>
      <PageHead title="Page not found" lede="That address is not part of the scorecard." />
      <div className="board" role="presentation">
        <div className="cell">
          <span className="cell-label">Error</span>
          <span className="cell-value">
            <Led value="404" label="404" tone="bad" className="big404" />
          </span>
        </div>
      </div>
      <p>
        <Link to="/">Back to the scoreboard</Link>
      </p>
    </>
  );
}
