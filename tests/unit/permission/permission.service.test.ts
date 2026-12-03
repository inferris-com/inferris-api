import { describe, expect, jest, test } from "@jest/globals";
import type { PermissionPgRepository } from "@/module/permission/permission.pg-repository.js";
import { PermissionService } from "@/module/permission/permission.service.js";

const node = {
  id: "permission",
  key: "chat.write",
  category: "general",
  description: null,
  is_active: true,
  created_at_ms: "100",
  updated_at_ms: "200",
} as const;
const nodeResponse = {
  id: "permission",
  key: "chat.write",
  category: "general",
  description: null,
  isActive: true,
  createdAtMs: "100",
  updatedAtMs: "200",
};
const rule = {
  permission_id: node.id,
  rank_key: "member",
  effect: "deny",
  created_at_ms: "100",
  updated_at_ms: "200",
} as const;
const ruleResponse = {
  permissionId: node.id,
  rankKey: "member",
  effect: "deny",
  createdAtMs: "100",
  updatedAtMs: "200",
};
const input = {
  key: node.key,
  category: node.category,
  description: null,
  isActive: true,
} as const;
const effect = { effect: "deny" } as const;

function setup() {
  const repo = {
    createPermissionNode: jest.fn<PermissionPgRepository["createPermissionNode"]>(),
    replacePermissionRule: jest.fn<PermissionPgRepository["replacePermissionRule"]>(),
    findPermissionNodeByKey: jest.fn<PermissionPgRepository["findPermissionNodeByKey"]>(),
    listPermissionNodes: jest.fn<PermissionPgRepository["listPermissionNodes"]>(),
    findPermissionRuleByMinRank: jest.fn<PermissionPgRepository["findPermissionRuleByMinRank"]>(),
    listPermissionRulesByPermissionKey:
      jest.fn<PermissionPgRepository["listPermissionRulesByPermissionKey"]>(),
  };
  return { repo, service: new PermissionService(repo as unknown as PermissionPgRepository) };
}

describe("PermissionService", () => {
  test("creates a permission and exposes the public response", async () => {
    const { repo, service } = setup();
    repo.createPermissionNode.mockResolvedValue({ status: "created", data: node });
    await expect(service.createPermissionNode(input)).resolves.toEqual(nodeResponse);
    expect(repo.createPermissionNode).toHaveBeenCalledWith(input);
  });
  test("rejects duplicate permission keys", async () => {
    const { repo, service } = setup();
    repo.createPermissionNode.mockResolvedValue({ status: "conflict" });
    await expect(service.createPermissionNode(input)).rejects.toMatchObject({
      code: "PERMISSION_KEY_ALREADY_EXISTS",
      permissionKey: node.key,
    });
  });
  test("replaces a rank rule without changing its deny effect", async () => {
    const { repo, service } = setup();
    repo.replacePermissionRule.mockResolvedValue({ status: "replaced", rule });
    await expect(service.replacePermissionRule(node.key, "member", effect)).resolves.toEqual(
      ruleResponse,
    );
    expect(repo.replacePermissionRule).toHaveBeenCalledWith(node.key, "member", effect);
  });
  test.each([
    ["permission_key_not_found", "PERMISSION_KEY_NOT_FOUND"],
    ["min_rank_key_not_found", "RANK_NOT_FOUND"],
  ] as const)("rejects rule replacement when %s", async (status, code) => {
    const { repo, service } = setup();
    repo.replacePermissionRule.mockResolvedValue({ status });
    await expect(service.replacePermissionRule(node.key, "member", effect)).rejects.toMatchObject({
      code,
    });
  });
  test("reads and lists nodes with query filters intact", async () => {
    const { repo, service } = setup();
    const query = { includeInactive: true, category: "general" } as const;
    repo.findPermissionNodeByKey.mockResolvedValue(node);
    repo.listPermissionNodes.mockResolvedValue([node]);
    await expect(service.findPermissionByKey(node.key)).resolves.toEqual(nodeResponse);
    await expect(service.listPermissions(query)).resolves.toEqual([nodeResponse]);
    expect(repo.listPermissionNodes).toHaveBeenCalledWith(query);
  });
  test("rejects a missing permission", async () => {
    const { repo, service } = setup();
    repo.findPermissionNodeByKey.mockResolvedValue(null);
    await expect(service.findPermissionByKey(node.key)).rejects.toMatchObject({
      code: "PERMISSION_KEY_NOT_FOUND",
    });
  });
  test("reads and lists rank rules including the permission key", async () => {
    const { repo, service } = setup();
    const joined = { ...rule, permission_key: node.key };
    const expected = { ...ruleResponse, permissionKey: node.key };
    repo.findPermissionRuleByMinRank.mockResolvedValue(joined);
    repo.listPermissionRulesByPermissionKey.mockResolvedValue([joined]);
    await expect(service.findPermissionRuleByMinRank(node.key, "member")).resolves.toEqual(
      expected,
    );
    await expect(service.listPermissionRules(node.key)).resolves.toEqual([expected]);
    repo.listPermissionRulesByPermissionKey.mockResolvedValue([]);
    await expect(service.listPermissionRules(node.key)).resolves.toEqual([]);
  });
  test("distinguishes missing rule from missing permission", async () => {
    const { repo, service } = setup();
    repo.findPermissionRuleByMinRank.mockResolvedValue(null);
    repo.listPermissionRulesByPermissionKey.mockResolvedValue(null);
    await expect(service.findPermissionRuleByMinRank(node.key, "member")).rejects.toMatchObject({
      code: "PERMISSION_RULE_NOT_FOUND",
      permissionRule: "chat.write:member",
    });
    await expect(service.listPermissionRules(node.key)).rejects.toMatchObject({
      code: "PERMISSION_KEY_NOT_FOUND",
    });
  });
});
