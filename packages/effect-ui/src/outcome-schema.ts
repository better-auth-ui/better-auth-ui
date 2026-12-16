import { Schema, type SchemaAST } from "effect"

// Default the tag only in case constructors: an outcome union must not select
// a case for a caller who omitted the discriminant from its make input.
export function outcomeCase<
  const Tag extends SchemaAST.LiteralValue,
  const Fields extends Schema.Struct.Fields
>(
  tag: Tag,
  fields: Fields
): {
  constructor: Schema.TaggedStruct<Tag, Fields>
  member: Schema.Struct<{ readonly _tag: Schema.Literal<Tag> } & Fields>
} {
  const constructor = Schema.TaggedStruct(tag, fields)
  const member = Schema.Struct({
    _tag: Schema.Literal(tag),
    ...fields
  })
  return { constructor, member }
}

export function withOutcomeCases<
  const Members extends readonly (Schema.Constraint & {
    readonly Type: { readonly _tag: string }
  })[],
  const Cases extends {
    readonly [Tag in Members[number]["Type"]["_tag"]]: Schema.Constraint & {
      readonly Type: { readonly _tag: Tag }
    }
  }
>(
  schema: Schema.Union<Members>,
  cases: Cases
): Schema.Union<Members> &
  Pick<
    Schema.toTaggedUnion<"_tag", Members>,
    "tag" | "discriminants" | "guards" | "isAnyOf" | "match" | "matchOrElse"
  > & { readonly cases: Cases } {
  const { tag, discriminants, guards, isAnyOf, match, matchOrElse } =
    Schema.toTaggedUnion("_tag")(schema)

  return Object.assign(schema, {
    tag,
    discriminants,
    cases,
    guards,
    isAnyOf,
    match,
    matchOrElse
  })
}
