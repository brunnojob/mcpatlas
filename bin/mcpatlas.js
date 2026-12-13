#!/usr/bin/env node
try {
  const { default: { main } } = await import('../cli-dist/cli.cjs')
  process.exitCode = await main(process.argv.slice(2))
} catch (error) {
  console.error(error.code === 'ERR_MODULE_NOT_FOUND'
    ? 'MCPAtlas is not built. In a source checkout, run npm ci and npm run build.'
    : `MCPAtlas: ${error.message}`)
  process.exitCode = 2
}
