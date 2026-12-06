import Link from "next/link";

export default function NotFound() {
  return (
    <div className="guide">
      <h1>No guide here</h1>
      <p className="headline">The link may be wrong, or the guide was generated on a copy of this site that did not save it.</p>
      <p><Link href="/">Look up an app</Link></p>
    </div>
  );
}
