import type { Path } from "@/lib/schema";
import { STAGE_LABEL } from "@/lib/schema";
import { BAND_LABEL, band } from "@/lib/time";

/** Both answers. "Months" on its own hides that your first customers can often connect today. */
export function Both({ path }: { path: Path }) {
  return (
    <span className="both">
      {(["pilot", "everyone"] as const).map((k) => (
        <span key={k} className={band(path, k)}>
          <small>{STAGE_LABEL[k]}</small> <b>{BAND_LABEL[band(path, k)]}</b>
        </span>
      ))}
    </span>
  );
}
