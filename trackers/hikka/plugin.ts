import type * as V from "../../sdk/vendetta";
import { account, friends, library } from "./library";
import { page, section } from "./pages";
import { filters, query } from "./search";
import { covers, series } from "./series";

export default { page, section, series, covers, search: { filters, query }, account, library, friends } satisfies V.Plugin;
