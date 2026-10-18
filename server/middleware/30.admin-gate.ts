import { enforceAdminGate } from "../utils/admin-gate";

export default defineEventHandler((event) => enforceAdminGate(event));
