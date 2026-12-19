import { parse } from 'acorn'

// Read literal metadata without running an inactive plugin or loading its dependencies.
// The running plugin can supply computed fields through the regular init event.
type Node = any
type Manifest = Partial<Pick<LX.UserApi.UserApiInfo, 'mfFields' | 'mfPlatform' | 'mfName' | 'version'>>
export function readMFManifest(script: string): Manifest {
  if (!script || script.length > 4 * 1024 * 1024) return {}
  try {
    const ast = parse(script, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true })
    const bindings = new Map<string, Node>()
    let root: Node
    const exports = new Map<string, Node>()
    const name = (node: Node): string => node?.name ?? node?.value ?? ''
    const path = (node: Node): string => node?.type === 'MemberExpression' ? path(node.object) + '.' + name(node.property) : name(node)
    for (const node of ast.body as Node[]) {
      const decl = node.declaration ?? node
      if (decl.type === 'VariableDeclaration') {
        for (const entry of decl.declarations) if (entry.id.type === 'Identifier') bindings.set(entry.id.name, entry.init)
      }
      if (node.type === 'ExportDefaultDeclaration') root = decl
      const exp = node.expression
      if (exp?.type !== 'AssignmentExpression' || exp.operator !== '=') continue
      const target = path(exp.left)
      if (target === 'module.exports' || target === 'exports.default' || target === 'module.exports.default') root = exp.right
      else if (/^(?:module\.)?exports\./.test(target)) exports.set(name(exp.left.property), exp.right)
      else if (exp.left.type === 'Identifier') bindings.set(target, exp.right)
    }
    const resolve = (node: Node) => {
      for (let i = 0; i < 12 && node?.type === 'Identifier'; i++) node = bindings.get(node.name)
      return node
    }
    const property = (node: Node, key: string) => resolve(resolve(node)?.properties?.find((p: Node) => name(p.key) === key)?.value)
    const field = (key: string) => property(root, key) ?? resolve(exports.get(key))
    const literal = (n: Node) => n?.type === 'Literal' && typeof n.value === 'string' ? n.value : n?.type === 'TemplateLiteral' && !n.expressions.length ? n.quasis[0].value.cooked : ''
    const result: Manifest = {}
    const platform = literal(field('platform')).trim().slice(0, 80)
    if (platform) result.mfPlatform = platform
    const title = literal(field('name')).trim().slice(0, 100)
    if (title) result.mfName = title
    const versionNode = field('version')
    const version = typeof versionNode?.value === 'number' ? String(versionNode.value) : literal(versionNode).trim()
    if (version) result.version = version.slice(0, 36)
    const fields = field('userVariables')
    if (fields?.type !== 'ArrayExpression') return result
    result.mfFields = []
    for (const entry of fields.elements) {
      const get = (k: string): string => literal(property(entry, k))
      const key = get('key')
      if (!key.trim() || key.length > 128 || ['__proto__', 'constructor', 'prototype'].includes(key) || result.mfFields.some(f => f.key === key)) continue
      result.mfFields.push({ key, name: (get('name') || key).slice(0, 100), hint: get('hint').slice(0, 200), type: get('type') === 'password' ? 'password' : 'text' })
      if (result.mfFields.length >= 40) break
    }
    return result
  } catch { return {} }
}

export function formatPluginVersion(value?: string) {
  const version = String(value ?? '').trim()
  return /^\d/.test(version) ? 'v' + version : version
}
