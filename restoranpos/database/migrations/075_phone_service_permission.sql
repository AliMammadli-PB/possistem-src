INSERT OR IGNORE INTO permissions (id, key, description)
VALUES ('perm-order-serve', 'order.serve', 'Mark ready items as served');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT rp.role_id, 'perm-order-serve'
FROM role_permissions rp
JOIN permissions p ON p.id = rp.permission_id AND p.key = 'order.create'
WHERE rp.role_id IN ('role-waiter', 'role-supervisor', 'role-manager', 'role-administrator');
