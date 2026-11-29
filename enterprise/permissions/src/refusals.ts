// What the module's routes share: a refusal thrown inside a transaction, so
// it rolls back what it did, and answered with its status and why.
import { fail } from "@nether/server/src/http.ts";
import type { FastifyReply } from "fastify";

/** A refusal thrown inside a transaction, so it rolls back what it did. */
export class Refused extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Whether a text has a control character, below the space. */
export function hasControl(text: string): boolean {
  for (let at = 0; at < text.length; at++) {
    if (text.charCodeAt(at) < 0x20) return true;
  }
  return false;
}

/** Runs a route's work, answering a refusal it throws with its status and why. */
export async function refusing(
  reply: FastifyReply,
  work: () => Promise<FastifyReply | object>,
): Promise<FastifyReply | object> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Refused) return fail(reply, error.status, error.message);
    throw error;
  }
}
