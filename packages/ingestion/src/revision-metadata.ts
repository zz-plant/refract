import type { ActorClass, HiddenField } from "@refract-org/evidence-graph";

export interface RevisionMetadata {
  revId: number;
  parentId: number;
  /** The parts of the revision the wiki says are hidden, when any are. */
  hidden?: HiddenField[];
  pageId: number;
  pageTitle: string;
  timestamp: string;
  user?: string;
  comment: string;
  size: number;
  minor: boolean;
  sha1?: string;
  /** "ip" or "temporary" when the revision says so; see Revision.actorClass. */
  actorClass?: ActorClass;
}
