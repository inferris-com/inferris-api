// Application inputs are independent of HTTP validation and storage implementations.
export type ListActorsInput = {
  limit: number;
  offset: number;
  name?: string | undefined;
  type?: "unspecified" | "system" | "application" | "user" | undefined;
};

export type SearchActorsInput = { q: string; limit: number };

export type ActorPatch = { name: string | null };
