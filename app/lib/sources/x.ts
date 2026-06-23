import "server-only";

import type { SearchOptions, Source } from "../shared/types";

export class XSource implements Source {
  name = "x" as const;
  displayName = "X";
  isDisabled = true;

  async search(
    _keywords?: string[],
    _opts?: SearchOptions,
  ): Promise<never> {
    throw new Error(
      "XSource is disabled in pilot-01; orchestrator should not call search()",
    );
  }
}
