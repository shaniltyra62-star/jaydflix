import { handleAdminManageRequest } from '../_lib/cinevaApi';

export default async function handler(req: any, res: any) {
  await handleAdminManageRequest(req, res);
}
