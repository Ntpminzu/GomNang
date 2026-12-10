import { loadConfig } from '../src/config/env.ts'
import { openDb } from '../src/infrastructure/database/client.ts'
import { backfillProjectAddresses } from '../src/modules/projects/project-address.backfill.ts'

const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && args[0] !== '--apply')) {
  console.error('Usage: node --env-file-if-exists=.env scripts/backfill-project-address.ts [--apply]')
  process.exitCode = 1
} else {
  try {
    const config = loadConfig()
    const opened = await openDb(config.dataDir, config.databaseUrl)
    try {
      console.log(JSON.stringify(await backfillProjectAddresses(opened.db, args.includes('--apply')), null, 2))
    } finally {
      await opened.close()
    }
  } catch (error) {
    console.error('PROJECT_ADDRESS_BACKFILL_FAILED', error instanceof Error ? error.name : 'UnknownError')
    process.exitCode = 1
  }
}
