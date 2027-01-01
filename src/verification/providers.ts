/** The kinds of check this package knows. */
import type { Provider } from "./provider.ts";
import { rstestProvider, type Ranges } from "./rstest-provider.ts";

export const providersFor = (ranges: Ranges): Provider[] => [rstestProvider(ranges)];
