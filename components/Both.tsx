import type { Path } from "@/lib/schema";
import { STAGE_LABEL } from "@/lib/schema";
import { reach } from "@/lib/time";

/** Both answers. "3 months" on its own hides that your first customers can often connect today. */
export function Both({ path }: { path: Path }) {
  return (
    <span className="both">
      {(["pilot", "everyone"] as const).map((k) => (
        <span key={k} className={reach(path, k).kind}>
          <small>{STAGE_LABEL[k]}</small> <b>{reach(path, k).short}</b>
        </span>
      ))}
    </span>
  );
}
