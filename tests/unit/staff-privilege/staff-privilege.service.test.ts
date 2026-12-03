import { describe, expect, jest, test } from "@jest/globals";
import type { StaffPrivilegePgRepository } from "@/module/staff-privilege/staff-privilege.pg-repository.js";
import { StaffPrivilegeService } from "@/module/staff-privilege/staff-privilege.service.js";

const row = {
  id: "privilege",
  actor_id: "actor",
  status: "active",
  role: "moderator",
  title: null,
  enrolled_by_actor_id: "enroller",
  revoked_by_actor_id: null,
  created_at_ms: "100",
  updated_at_ms: "200",
} as const;
const response = {
  id: "privilege",
  actorId: "actor",
  status: "active",
  role: "moderator",
  title: null,
  enrolledByActorId: "enroller",
  revokedByActorId: null,
  createdAtMs: "100",
  updatedAtMs: "200",
};

function setup() {
  const repo = {
    listPrivileges: jest.fn<StaffPrivilegePgRepository["listPrivileges"]>(),
    findPrivilegeById: jest.fn<StaffPrivilegePgRepository["findPrivilegeById"]>(),
    listPrivilegesByActorId: jest.fn<StaffPrivilegePgRepository["listPrivilegesByActorId"]>(),
    createPrivilege: jest.fn<StaffPrivilegePgRepository["createPrivilege"]>(),
    updatePrivilege: jest.fn<StaffPrivilegePgRepository["updatePrivilege"]>(),
    revokePrivilege: jest.fn<StaffPrivilegePgRepository["revokePrivilege"]>(),
  };
  return {
    repo,
    service: new StaffPrivilegeService(repo as unknown as StaffPrivilegePgRepository),
  };
}

describe("StaffPrivilegeService", () => {
  test("preserves pagination, status, role and enrollment attribution", async () => {
    const { repo, service } = setup();
    const query = { limit: 10, offset: 20, status: "active", role: "moderator" } as const;
    repo.listPrivileges.mockResolvedValue({ rows: [row], total: 31, limit: 10, offset: 20 });
    await expect(service.listPrivileges(query)).resolves.toEqual({
      rows: [response],
      total: 31,
      limit: 10,
      offset: 20,
    });
    expect(repo.listPrivileges).toHaveBeenCalledWith(query);
  });
  test("reads by privilege and actor", async () => {
    const { repo, service } = setup();
    repo.findPrivilegeById.mockResolvedValue(row);
    repo.listPrivilegesByActorId.mockResolvedValue([row]);
    await expect(service.getPrivilege(row.id)).resolves.toEqual(response);
    await expect(service.listPrivilegesByActorId(row.actor_id)).resolves.toEqual([response]);
    expect(repo.listPrivilegesByActorId).toHaveBeenCalledWith(row.actor_id);
  });
  test("creates a privilege with the enrolling actor", async () => {
    const { repo, service } = setup();
    const input = { actorId: row.actor_id, role: row.role, status: row.status };
    repo.createPrivilege.mockResolvedValue(row);
    await expect(service.createPrivilege(input, "enroller")).resolves.toEqual(response);
    expect(repo.createPrivilege).toHaveBeenCalledWith(input, "enroller");
  });
  test("updates a privilege without obscuring suspension", async () => {
    const { repo, service } = setup();
    const input = { status: "suspended" } as const;
    repo.updatePrivilege.mockResolvedValue({ ...row, status: "suspended" });
    await expect(service.updatePrivilege(row.id, input)).resolves.toEqual({
      ...response,
      status: "suspended",
    });
    expect(repo.updatePrivilege).toHaveBeenCalledWith(row.id, input);
  });
  test("revokes a privilege and preserves the revoking actor", async () => {
    const { repo, service } = setup();
    repo.revokePrivilege.mockResolvedValue({
      ...row,
      status: "revoked",
      revoked_by_actor_id: "revoker",
    });
    await expect(service.revokePrivilege(row.id, "revoker")).resolves.toEqual({
      ...response,
      status: "revoked",
      revokedByActorId: "revoker",
    });
    expect(repo.revokePrivilege).toHaveBeenCalledWith(row.id, "revoker");
  });
  test("rejects reads, updates and revocations of nonexistent privileges", async () => {
    const { repo, service } = setup();
    repo.findPrivilegeById.mockResolvedValue(undefined);
    repo.updatePrivilege.mockResolvedValue(undefined);
    repo.revokePrivilege.mockResolvedValue(undefined);
    await expect(service.getPrivilege("missing")).rejects.toMatchObject({
      code: "STAFF_PRIVILEGE_NOT_FOUND",
    });
    await expect(
      service.updatePrivilege("missing", { role: "administrator" }),
    ).rejects.toMatchObject({ code: "STAFF_PRIVILEGE_NOT_FOUND" });
    await expect(service.revokePrivilege("missing", null)).rejects.toMatchObject({
      code: "STAFF_PRIVILEGE_NOT_FOUND",
    });
  });
});
