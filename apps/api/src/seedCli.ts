import { createSeededState } from './seed.js';
import { LocalStore } from './store/db.js';

const state = createSeededState(2026);
const store = new LocalStore(state);
store.replaceAll(state);
console.log(
  `Seeded TankerPilot: ${state.trucks.length} trucks, ${state.sites.length} sites, ${state.tanks.length} tanks, ${state.orders.length} ready orders.`
);
