import type { ApiInput, ApiMethod, ApiOutput } from '@shared/ipc-contract'

type Args<M extends ApiMethod> = ApiInput<M> extends void ? [] : [input: ApiInput<M>]

/** Typed call into the main process. Rejects with an Error whose message is ready to show. */
export async function call<M extends ApiMethod>(method: M, ...args: Args<M>): Promise<Awaited<ApiOutput<M>>> {
  const res = await window.greybook.call(method, args[0] ?? null)
  if (!res.ok) throw new Error(res.error)
  return res.data as Awaited<ApiOutput<M>>
}

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))
