import { Router } from 'express';
import { getDb } from '../db/connection.js';

export const auditRouter = Router();

auditRouter.get('/', (req, res) => {
  const db = getDb();
  const role = typeof req.query.role === 'string' ? req.query.role.trim() : '';
  const entityType = typeof req.query.entityType === 'string' ? req.query.entityType.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const animalIdFilter = Number(req.query.animalId) || null;

  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 25));

  const rows = db
    .prepare(
      `SELECT l.id, l.created_at, l.user_name, l.user_role, l.animal_id,
              l.action, l.entity_type, l.summary, l.payload_json,
              a.inv_number_raw as animal_inv, a.inzh_raw as animal_inzh, a.nickname as animal_nickname
       FROM audit_logs l
       LEFT JOIN animals a ON a.id = l.animal_id
       ORDER BY l.id DESC`
    )
    .all() as Array<{
    id: number;
    created_at: string;
    user_name: string;
    user_role: string;
    animal_id: number | null;
    action: string;
    entity_type: string;
    summary: string;
    payload_json: string | null;
    animal_inv: string | null;
    animal_inzh: string | null;
    animal_nickname: string | null;
  }>;

  const rolesSet = new Set<string>();
  const entitySet = new Set<string>();
  for (const r of rows) {
    if (r.user_role) rolesSet.add(r.user_role);
    if (r.entity_type) entitySet.add(r.entity_type);
  }

  const filtered = rows.filter((r) => {
    if (role && role !== 'all' && r.user_role !== role) return false;
    if (entityType && entityType !== 'all' && r.entity_type !== entityType) return false;
    if (animalIdFilter && r.animal_id !== animalIdFilter) return false;
    if (search) {
      const hay = [
        r.user_name,
        r.user_role,
        r.summary,
        r.animal_inv ?? '',
        r.animal_inzh ?? '',
        r.animal_nickname ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;

  const items = filtered.slice(offset, offset + pageSize).map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    userName: r.user_name,
    userRole: r.user_role,
    animalId: r.animal_id,
    animalInv: r.animal_inv,
    animalInzh: r.animal_inzh,
    animalNickname: r.animal_nickname,
    action: r.action,
    entityType: r.entity_type,
    summary: r.summary,
    payload: r.payload_json ? (JSON.parse(r.payload_json) as Record<string, unknown>) : null,
  }));

  res.json({
    ok: true,
    total,
    page: safePage,
    pageSize,
    totalPages,
    facets: {
      roles: Array.from(rolesSet).sort((a, b) => a.localeCompare(b, 'ru')),
      entityTypes: Array.from(entitySet).sort((a, b) => a.localeCompare(b, 'ru')),
    },
    items,
  });
});
