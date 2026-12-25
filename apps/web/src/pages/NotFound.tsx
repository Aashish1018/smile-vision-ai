import { Link } from "react-router-dom";
import { Missing } from "@/components/Missing";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <Missing what="page" title={["This page", "fell out"]} lead="Nothing lives at this address, so it may be old or mistyped">
      <Button asChild size="lg" variant="secondary">
        <Link to="/">Take me home</Link>
      </Button>
    </Missing>
  );
}
