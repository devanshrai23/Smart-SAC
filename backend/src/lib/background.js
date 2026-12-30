import { logger } from "./logger.js";

/** Work the caller must not wait for or hear about, because its time or its failure would tell a stranger something */
export const inBackground = (name, work) => {
  work().catch((err) => logger.error({ err }, `${name} failed`));
};
