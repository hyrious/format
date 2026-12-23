// Stylistic checks env.TEST for warnings and lazy-loads Node packages for unused rules.
export const env = {}
export function createRequire() {
  throw new Error('This rule requires Node.js')
}
