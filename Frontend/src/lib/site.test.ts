import { shareMark } from "./site";

afterEach(() => vi.unstubAllEnvs());

describe("shareMark", () => {
  it("is the bare address of the deployed site", () => {
    vi.stubEnv("VITE_SITE_URL", "https://rewind.example.com/");
    expect(shareMark()).toBe("rewind.example.com");
  });

  it("names the app when there is no public address", () => {
    vi.stubEnv("VITE_SITE_URL", "");
    expect(shareMark()).toBe("made with rewind");
  });
});
