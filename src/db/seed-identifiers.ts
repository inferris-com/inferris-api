export const dummyId = "00000000-0000-0000-0000-000000000001";
export const dummyId2 = "00000000-0000-0000-0000-000000000002";
export const dummyId3 = "00000000-0000-0000-0000-000000000003";
export const dummyId4 = "00000000-0000-0000-0000-000000000004";
export const dummyId5 = "00000000-0000-0000-0000-000000000005";
export const dummyId6 = "00000000-0000-0000-0000-000000000006";
export const dummyId7 = "00000000-0000-0000-0000-000000000007";

export const seedIdentifiers = {
  api_keys: {
    dev_super: dummyId, // superadmin
    dev: dummyId2, // *, but no superadmin
    read_only: dummyId3,
    write_only: dummyId4,
    read_write: dummyId5,
    moderator: dummyId6,
    admin: dummyId7,
  },

  actors: {
    system: dummyId,
    seed: "20000000-0000-0000-0000-000000000002",
    dummy: "00000000-0000-0000-0000-000000000003",
    moderatorDummy: "00000000-0000-0000-0000-000000000004",
    adminDummy: "00000000-0000-0000-0000-000000000005",
    developerDummy: "00000000-0000-0000-0000-000000000006",
    refrizor: "7d16b15d-bb22-4a6d-80db-6213b3d75007",
  },

  argusUsers: {
    refrizor: "60000000-0000-0000-0000-000000000001",
  },

  players: {
    dummy: "00000000-0000-0000-0000-000000000003",
    moderatorDummy: "00000000-0000-0000-0000-000000000004",
    adminDummy: "00000000-0000-0000-0000-000000000005",
    refrizor: "7d16b15d-bb22-4a6d-80db-6213b3d75007",
  },

  badges: {
    ghost: 1,
    dev: 2,
    supporter: 3,
    bugHunter: 4,
    tester: 5,
    inactive: 6,
    oneYear: 7,
    twoYear: 8,
    threeYear: 9,
    fourYear: 10,
    fiveYear: 11,
  },

  servers: {
    velocity: dummyId,
    lobby: dummyId2,
    lockdownMinigames: dummyId3,
    devMinRank: dummyId4,
    devPermission: dummyId5,
  },

  networkSessions: {
    refrizor: "50000000-0000-0000-0000-000000000001",
    dummy: "50000000-0000-0000-0000-000000000002",
    moderatorDummy: "50000000-0000-0000-0000-000000000003",
    adminDummy: "50000000-0000-0000-0000-000000000004",
  },

  permissions: {
    serverAccessDev2: dummyId,
    serverAccessAll: dummyId2,
    lockdownBypass: dummyId3,
    punishBan: "10000000-0000-0000-0000-000000000001",
    punishMute: "10000000-0000-0000-0000-000000000002",
    punishWarn: "10000000-0000-0000-0000-000000000003",
    punishKick: "10000000-0000-0000-0000-000000000004",
    punishRevoke: "10000000-0000-0000-0000-000000000005",
    infractionRead: "10000000-0000-0000-0000-000000000006",
    rankSet: "10000000-0000-0000-0000-000000000007",
    profileRead: "10000000-0000-0000-0000-000000000008",
    staffLookup: "10000000-0000-0000-0000-000000000009",
    badgeAward: "10000000-0000-0000-0000-000000000010",
    badgeRevoke: "10000000-0000-0000-0000-000000000011",
    watchlistRead: "10000000-0000-0000-0000-000000000012",
    watchlistWrite: "10000000-0000-0000-0000-000000000013",
    reportsCreate: "10000000-0000-0000-0000-000000000014",
    reportsRead: "10000000-0000-0000-0000-000000000015",
    catalogRead: "10000000-0000-0000-0000-000000000016",
    serversRead: "10000000-0000-0000-0000-000000000017",
  },
} as const;
