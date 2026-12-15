import { createChkszProvider, chkszRedactionRules } from "./chksz/index.js";
import {
  createBodianProvider,
  bodianRedactionRules,
} from "./bodian/index.js";
import { registerRedactionRules } from "../core/utils.js";
import { validateProviders } from "./contract.js";

export const createDefaultProviders = (runtime, sessions, shared) => {
  registerRedactionRules([...chkszRedactionRules, ...bodianRedactionRules]);
  return validateProviders([
    createChkszProvider(runtime, sessions, shared),
    createBodianProvider(runtime, sessions, shared),
  ]);
};
