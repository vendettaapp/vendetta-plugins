import type * as V from "../../sdk/vendetta";
import { account, library } from "./library";
import { page, section } from "./pages";
import { filters, query } from "./search";
import { chapters, covers, series } from "./series";

export default { page, section, series, chapters, covers, search: { filters, query }, account, library } satisfies V.Plugin;
