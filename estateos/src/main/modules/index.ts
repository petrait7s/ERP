import { registerInventory } from './inventory'
import { registerProcurement } from './procurement'
import { registerCheques } from './cheques'
import { registerSales } from './sales'
import { registerProject } from './project'
import { registerConstruction } from './construction'
import { registerAccounts } from './accounts'

let done = false

/** Wire every module's business rules into the generic entity service. */
export function registerAllModules(): void {
  if (done) return
  done = true
  registerProject()
  registerSales()
  registerCheques()
  registerInventory()
  registerProcurement()
  registerConstruction()
  registerAccounts()
}
