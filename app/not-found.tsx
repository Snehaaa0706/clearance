import Link from "next/link";

export default function NotFound() {
  return (
    <div className="guide">
      <div className="lead short">
        <h1>No guide here</h1>
        <p className="headline">The link may be wrong, or the guide was generated on a copy of this site that did not save it.</p>
        <p className="actions"><Link className="button" href="/">Look up an app</Link></p>
      </div>
    </div>
  );
}
