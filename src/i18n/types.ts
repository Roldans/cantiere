// Message typing. The English table is the source of truth; placeholders are read from its literal text.

export type Plural = { one: string; other: string; zero?: string; two?: string; few?: string; many?: string }
export type Message = string | Plural

export type ParamValue = string | number

type Names<S extends string> = S extends `${string}{${infer P}}${infer R}` ? P | Names<R> : never
type TextOf<M> = M extends string ? M : M extends Plural ? M[keyof M] & string : never

/** Parameters a message needs. A plural message always needs a numeric `count`. */
export type ParamsOf<M> = M extends string
  ? { [P in Names<M>]: ParamValue }
  : { count: number } & { [P in Exclude<Names<TextOf<M>>, 'count'>]: ParamValue }

export type ArgsFor<M> = keyof ParamsOf<M> extends never ? [] : [params: ParamsOf<M>]
