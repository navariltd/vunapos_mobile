describe("trusted update origin migration", () => {
  const originalEnvironment = process.env;
  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnvironment };
    delete process.env.EXPO_PUBLIC_VUNAPOS_UPDATE_SERVER_URL;
    delete process.env.EXPO_PUBLIC_VUNAPOS_UPDATE_CHANNEL;
    delete process.env.EXPO_PUBLIC_VUNAPOS_UPDATES_ENABLED;
  });
  afterEach(() => { process.env = originalEnvironment; });

  it("checks the shared release host by default without changing the production channel", () => {
    const { appUpdateConfig } = require("@/config/updateConfig");
    expect(appUpdateConfig).toEqual({
      enabled: true, serverUrl: "https://releases.navari.co.ke", channel: "Production",
    });
  });

  it("retains explicit preview build overrides", () => {
    process.env.EXPO_PUBLIC_VUNAPOS_UPDATE_SERVER_URL = "https://preview.example.test";
    process.env.EXPO_PUBLIC_VUNAPOS_UPDATE_CHANNEL = "Preview";
    process.env.EXPO_PUBLIC_VUNAPOS_UPDATES_ENABLED = "false";
    const { appUpdateConfig } = require("@/config/updateConfig");
    expect(appUpdateConfig).toEqual({
      enabled: false, serverUrl: "https://preview.example.test", channel: "Preview",
    });
  });
});
