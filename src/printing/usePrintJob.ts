import { useCallback, useRef, useState } from "react";
import { printErrorMessage } from "./printErrors";
import type { PrintDocument } from "./printDocument";
import { printDocument, type PrintOutcome } from "./printService";

export interface PrintJobState {
  phase: "idle" | "preparing" | "dialog" | PrintOutcome | "failed";
  error: string | null;
}

const IDLE: PrintJobState = { phase: "idle", error: null };

/** Print status of a page. `run` never throws: failures are in `state.error`. */
export function usePrintJob() {
  const [state, setState] = useState<PrintJobState>(IDLE);
  const latest = useRef(0);
  const preparing = useRef(new Set<string>());

  const run = useCallback(async (
    key: string,
    prepare: () => PrintDocument | Promise<PrintDocument>,
    onDialog?: (sectionIds: string[]) => void,
  ): Promise<void> => {
    if (preparing.current.has(key)) return;
    preparing.current.add(key);
    // Only the most recent job drives the status on screen.
    const id = ++latest.current;
    const update = (next: PrintJobState) => { if (latest.current === id) setState(next); };
    update({ phase: "preparing", error: null });
    try {
      const outcome = await printDocument(await prepare(), {
        key,
        onPhase: (phase, sectionIds) => {
          if (phase === "dialog") onDialog?.(sectionIds);
          update({ phase, error: null });
        },
      });
      update({ phase: outcome, error: null });
    } catch (error) {
      update({ phase: "failed", error: printErrorMessage(error) });
    } finally {
      preparing.current.delete(key);
    }
  }, []);

  return { state, busy: state.phase === "preparing" || state.phase === "dialog", run };
}
