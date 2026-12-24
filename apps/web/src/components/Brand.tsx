import { Link } from "react-router-dom";

/** The name, set as on the landing page, which it leads back to. */
export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="SmileOS, home">
      SmileOS
    </Link>
  );
}
