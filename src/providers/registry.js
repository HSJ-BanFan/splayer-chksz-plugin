import { createChkszProvider, chkszRedactionRules } from "./chksz/index.js";
import {
  createJianbinProvider,
  jianbinRedactionRules,
} from "./jianbin/index.js";
import { registerRedactionRules } from "../core/utils.js";
import { validateProviders } from "./contract.js";

export const createDefaultProviders = (runtime, sessions, shared) => {
  registerRedactionRules([...chkszRedactionRules, ...jianbinRedactionRules]);
  return validateProviders([
    createChkszProvider(runtime, sessions, shared),
    createJianbinProvider(runtime, sessions, shared),
  ]);
};
