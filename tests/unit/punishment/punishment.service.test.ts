import { describe, expect, jest, test } from "@jest/globals";

import type { CreatePunishmentInput } from "@/module/punishment/punishment.operations.js";
import type { PunishmentEventPublisher } from "@/module/punishment/punishment.publisher.js";
import type { PunishmentRecord } from "@/module/punishment/punishment.records.js";
import type { PunishmentRepository } from "@/module/punishment/punishment.repository.js";
import { PunishmentService } from "@/module/punishment/punishment.service.js";

const subjectActorId = "00000000-0000-0000-0000-000000000101";
const issuerActorId = "00000000-0000-0000-0000-000000000102";
const record: PunishmentRecord = {
  id: "00000000-0000-0000-0000-000000000103",
  code: "BOUNDARY01",
  subject_actor_id: subjectActorId,
  issuer_actor_id: issuerActorId,
  server_origin_id: null,
  type: "warn",
  reason: null,
  note: null,
  is_silent: false,
  is_active: false,
  ends_at_ms: null,
  lifted_cause: null,
  lifted_at_ms: null,
  lifted_by_actor_id: null,
  lift_note: null,
  created_at_ms: "1000",
  updated_at_ms: null,
};
const input: CreatePunishmentInput = { subjectActorId, type: "warn", isSilent: false };

function setup() {
  const repository = {
    listPunishments: jest.fn<PunishmentRepository["listPunishments"]>(),
    findPunishmentById: jest.fn<PunishmentRepository["findPunishmentById"]>(),
    findPunishmentByCode: jest.fn<PunishmentRepository["findPunishmentByCode"]>(),
    findSubjectActorId: jest
      .fn<PunishmentRepository["findSubjectActorId"]>()
      .mockResolvedValue(subjectActorId),
    createPunishment: jest
      .fn<PunishmentRepository["createPunishment"]>()
      .mockResolvedValue({ status: "created", punishment: record }),
    revokePunishment: jest.fn<PunishmentRepository["revokePunishment"]>(),
    expirePunishments: jest.fn<PunishmentRepository["expirePunishments"]>().mockResolvedValue([]),
    findActivePunishment: jest
      .fn<PunishmentRepository["findActivePunishment"]>()
      .mockResolvedValue(null),
    punishmentExists: jest.fn<PunishmentRepository["punishmentExists"]>(),
  } satisfies PunishmentRepository;
  const publisher = { publish: jest.fn<PunishmentEventPublisher["publish"]>() };
  return { repository, publisher, service: new PunishmentService(repository, publisher) };
}

describe("punishment service", () => {
  test("retries code collisions and publishes only the successful creation", async () => {
    const { repository, publisher, service } = setup();
    repository.createPunishment.mockResolvedValueOnce({ status: "code_conflict" });

    const response = await service.createPunishment(input, issuerActorId);

    expect(repository.createPunishment).toHaveBeenCalledTimes(2);
    expect(repository.createPunishment).toHaveBeenLastCalledWith({
      ...input,
      issuerActorId,
      code: expect.stringMatching(/^[A-Z0-9]{10}$/),
    });
    expect(publisher.publish).toHaveBeenCalledTimes(1);
    expect(publisher.publish).toHaveBeenCalledWith({
      event: "punishment.created",
      punishment: response,
    });
  });

  test("stops after five code collisions without publishing a creation", async () => {
    const { repository, publisher, service } = setup();
    repository.createPunishment.mockResolvedValue({ status: "code_conflict" });

    await expect(service.createPunishment(input, issuerActorId)).rejects.toThrow(
      "Failed to generate a unique punishment code.",
    );
    expect(repository.createPunishment).toHaveBeenCalledTimes(5);
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  test("does not retry unrelated repository errors or publish a creation", async () => {
    const { repository, publisher, service } = setup();
    const error = new Error("Storage unavailable");
    repository.createPunishment.mockRejectedValue(error);

    await expect(service.createPunishment(input, issuerActorId)).rejects.toBe(error);
    expect(repository.createPunishment).toHaveBeenCalledTimes(1);
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  test.each([
    { ...input, endsAtMs: null },
    { ...input, type: "kick" as const, endsAtMs: "1" },
    { ...input, type: "mute" as const, endsAtMs: "1" },
    { ...input, type: "ban" as const, endsAtMs: "1" },
  ])("rejects invalid duration before accessing storage: %j", async (invalidInput) => {
    const { repository, service } = setup();
    await expect(service.createPunishment(invalidInput, issuerActorId)).rejects.toMatchObject({
      code: "INVALID_PUNISHMENT_DURATION",
    });
    expect(repository.findSubjectActorId).not.toHaveBeenCalled();
    expect(repository.createPunishment).not.toHaveBeenCalled();
  });

  test("rejects unresolved subjects before expiring or creating punishments", async () => {
    const { repository, service } = setup();
    repository.findSubjectActorId.mockResolvedValue(null);
    await expect(service.createPunishment(input, issuerActorId)).rejects.toMatchObject({
      code: "INVALID_PUNISHMENT_SUBJECT",
    });
    expect(repository.expirePunishments).not.toHaveBeenCalled();
    expect(repository.createPunishment).not.toHaveBeenCalled();
  });

  test("expires stale punishments and publishes expiry before checking active conflicts", async () => {
    const { repository, publisher, service } = setup();
    repository.expirePunishments.mockResolvedValue([
      { ...record, type: "mute", lifted_cause: "expired", lifted_at_ms: "2000" },
    ]);
    repository.findActivePunishment.mockResolvedValue({ ...record, type: "mute", is_active: true });

    await expect(
      service.createPunishment({ ...input, type: "mute" }, issuerActorId),
    ).rejects.toMatchObject({ code: "ACTIVE_PUNISHMENT_CONFLICT" });
    expect(repository.expirePunishments).toHaveBeenCalledWith(subjectActorId, "mute", undefined);
    expect(publisher.publish).toHaveBeenCalledWith({
      event: "punishment.expired",
      punishment: expect.objectContaining({ liftedCause: "expired", isActive: false }),
    });
    expect(publisher.publish.mock.invocationCallOrder[0]).toBeLessThan(
      repository.findActivePunishment.mock.invocationCallOrder[0]!,
    );
    expect(repository.createPunishment).not.toHaveBeenCalled();
  });

  test.each([
    [true, "PUNISHMENT_ALREADY_REVOKED"],
    [false, "PUNISHMENT_NOT_FOUND"],
  ])("distinguishes failed revocation when existence is %s", async (exists, code) => {
    const { repository, publisher, service } = setup();
    repository.revokePunishment.mockResolvedValue(null);
    repository.punishmentExists.mockResolvedValue(exists);
    await expect(service.revokePunishment(record.id, {}, issuerActorId)).rejects.toMatchObject({
      code,
    });
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  test("maps revocation and publishes its committed result", async () => {
    const { repository, publisher, service } = setup();
    repository.revokePunishment.mockResolvedValue({
      ...record,
      type: "mute",
      lifted_cause: "revoked",
      lifted_at_ms: "2000",
      lifted_by_actor_id: issuerActorId,
    });
    const response = await service.revokePunishment(
      record.id,
      { reason: "Reviewed" },
      issuerActorId,
    );
    expect(repository.revokePunishment).toHaveBeenCalledWith({
      punishmentId: record.id,
      liftedByActorId: issuerActorId,
      reason: "Reviewed",
    });
    expect(response).toMatchObject({ isActive: false, liftedCause: "revoked" });
    expect(publisher.publish).toHaveBeenCalledWith({
      event: "punishment.revoked",
      punishment: response,
    });
    expect(repository.punishmentExists).not.toHaveBeenCalled();
  });
});
