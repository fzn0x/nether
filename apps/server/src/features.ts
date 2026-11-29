// The console's Features page's routes (ADR 0079): each enterprise feature's
// switch, for instance admins, and turning one on or off where the
// environment does not pin it. They are in every build: without them, a
// feature off could be turned on only by the environment.
import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  HookHandlerDoneFunction,
} from "fastify";
import type { Database } from "./db.ts";
import {
  type EnterpriseFeature,
  type EnterpriseSwitches,
  isEnterpriseFeature,
  switchVariable,
} from "./enterprise.ts";
import { fail } from "./http.ts";
import type { NodeVersion } from "./nodes.ts";
import { accountOf, signedIn } from "./sessions.ts";
import { type ServerEvents, accountActor, originOf } from "./events.ts";

/**
 * The features a node of an older version does not enforce, turned on only
 * while every node listed runs this version or a later one: an older node
 * reads a custom role as its base (ADR 0089).
 */
const needsEveryNode: ReadonlySet<EnterpriseFeature> = new Set(["permissions"]);

/** This node's version, and the nodes listed now of an older one. */
export interface NodeVersions {
  readonly version: string;
  readonly older: () => Promise<readonly NodeVersion[]>;
}

function named(nodes: readonly NodeVersion[]): string {
  return nodes.map((node) => `${node.name} (${node.version})`).join(", ");
}

/**
 * What the server's log says when the environment pins on a feature that
 * older nodes listed beside this one do not enforce, which it cannot
 * refuse as the Features page does; undefined when none is.
 */
export async function pinnedBesideOlderNodes(
  switches: EnterpriseSwitches,
  nodes: NodeVersions,
): Promise<string | undefined> {
  const pinned = [...needsEveryNode].find((feature) => switches.pinned(feature) === true);
  if (pinned === undefined) return undefined;
  const older = await nodes.older();
  if (older.length === 0) return undefined;
  return `${switchVariable(pinned)} is on, but nodes of an older version run: ${named(older)}. They do not enforce the ${pinned} feature until each runs ${nodes.version} or later.`;
}

/** A route's check that its account is an instance admin, after `signedIn`. */
export function instanceAdmin(what: string) {
  return (request: FastifyRequest, reply: FastifyReply, done: HookHandlerDoneFunction): void => {
    if (accountOf(request).instanceAdmin) {
      done();
      return;
    }
    fail(reply, 403, `Only an instance admin may ${what}.`);
  };
}

/**
 * The routes of the enterprise features' switches. `switched` hears of each
 * switch this server moves, for what it changes to take effect at once.
 * `nodes` lists the nodes of an older version than this one, while which a
 * feature they do not enforce is not turned on.
 */
export function registerFeatures(
  app: FastifyInstance,
  db: Database,
  switches: EnterpriseSwitches,
  events: ServerEvents,
  switched: (feature: EnterpriseFeature) => void = () => undefined,
  nodes?: NodeVersions,
): void {
  const account = signedIn(db);

  app.get(
    "/api/instance/features",
    { preHandler: [account, instanceAdmin("see the server's features")] },
    async () => ({ features: await switches.states() }),
  );

  app.put<{ Params: { feature: string }; Body: { on: boolean } }>(
    "/api/instance/features/:feature",
    {
      schema: {
        body: {
          type: "object",
          required: ["on"],
          additionalProperties: false,
          properties: { on: { type: "boolean" } },
        },
      },
      preHandler: [account, instanceAdmin("turn the server's features on or off")],
    },
    async (request, reply) => {
      const { feature } = request.params;
      if (!isEnterpriseFeature(feature)) return fail(reply, 404, "There is no such feature.");
      if (switches.pinned(feature) !== undefined) {
        return fail(reply, 409, `${switchVariable(feature)} sets it: change it there.`);
      }
      if (!switches.available(feature)) {
        return fail(reply, 409, `This build of Nether has no ${feature} module.`);
      }
      const was = await switches.on(feature);
      if (request.body.on && !was && needsEveryNode.has(feature) && nodes !== undefined) {
        const older = await nodes.older();
        if (older.length > 0) {
          return fail(
            reply,
            409,
            `Nodes of an older version run: ${named(older)}. They would not enforce this feature: turn it on once each runs ${nodes.version} or later.`,
          );
        }
      }
      await db.transaction(async (tx) => {
        await switches.set(feature, request.body.on, tx);
        if (was === request.body.on) return;
        await events.emit(
          tx,
          {
            action: "instance.feature_changed",
            actor: accountActor(accountOf(request).id),
            target: { type: "feature", id: feature, name: feature },
            details: { feature, on: request.body.on },
          },
          originOf(request),
        );
      });
      switched(feature);
      return (await switches.states()).find((state) => state.feature === feature);
    },
  );
}
