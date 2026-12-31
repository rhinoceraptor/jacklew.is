{
  description = "jacklew.is: personal site (resume, blog, photos), built with Astro";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      inherit (nixpkgs) lib;
      # Linux only, because nixpkgs doesn't package Chromium for macOS, and we need it to
      # print the resume PDF.
      systems = [
        "x86_64-linux"
        "aarch64-linux"
      ];
      forAllSystems = f: lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      packages = forAllSystems (
        pkgs:
        let
          nodejs = pkgs.nodejs_26;
          pnpm = pkgs.pnpm_12;

          # Only include files the build reads, so editing the README or CI config doesn't
          # rebuild the site.
          src = lib.fileset.toSource {
            root = ./.;
            fileset = lib.fileset.unions [
              ./package.json
              ./pnpm-lock.yaml
              ./astro.config.mjs
              ./tsconfig.json
              ./src
              ./public
              ./scripts # type-checked by `astro check`
            ];
          };

          # Every package in pnpm-lock.yaml, fetched once. After changing dependencies,
          # set `hash = lib.fakeHash;`, run `nix build`, and paste the hash from the error.
          pnpmDeps = pkgs.fetchPnpmDeps {
            pname = "jacklew.is";
            version = "0";
            inherit src pnpm;
            fetcherVersion = 5;
            hash = "sha256-Xi+iVY9PdnMPAIgkx68RLBdBhFUJ5e2YCNQer8RQS5s=";
          };

          # The shared setup for the build and the type check: Node, pnpm, and
          # node_modules installed offline from pnpmDeps.
          mkPnpmRun =
            name:
            {
              env ? { },
              ...
            }@attrs:
            pkgs.stdenvNoCC.mkDerivation (
              attrs
              // {
                inherit name src pnpmDeps;
                dontFixup = true; # static files; nothing to patch
                nativeBuildInputs = [
                  nodejs
                  pnpm
                  pkgs.pnpmConfigHook
                ];
                env = {
                  ASTRO_TELEMETRY_DISABLED = "1";
                }
                // env;
              }
            );

          # Analytics stay off unless PUBLIC_GA_MEASUREMENT_ID is set and the build is
          # evaluated with --impure (see README.md); a pure evaluation always reads "".
          gaMeasurementId = builtins.getEnv "PUBLIC_GA_MEASUREMENT_ID";
        in
        {
          default = self.packages.${pkgs.stdenv.hostPlatform.system}.site;

          # The static site: what `pnpm build` writes to dist/, resume PDF included.
          site = mkPnpmRun "jacklew.is" {
            env = {
              CHROMIUM_PATH = lib.getExe pkgs.chromium;
              # Fallback fonts for Chromium; the page's own fonts are self-hosted.
              FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
            }
            // lib.optionalAttrs (gaMeasurementId != "") {
              PUBLIC_GA_MEASUREMENT_ID = gaMeasurementId;
            };
            buildPhase = ''
              runHook preBuild
              pnpm build
              runHook postBuild
            '';
            installPhase = ''
              runHook preInstall
              cp -r dist $out
              runHook postInstall
            '';
          };

          # `pnpm check`: type-checks the .astro and .ts files.
          check = mkPnpmRun "jacklew.is-check" {
            buildPhase = ''
              runHook preBuild
              pnpm check
              runHook postBuild
            '';
            installPhase = "touch $out";
          };
        }
      );

      checks = forAllSystems (pkgs: {
        inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) site check;
      });

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShellNoCC {
          packages = [
            pkgs.nodejs_26
            pkgs.pnpm_12
            pkgs.chromium # resume PDF and photo maps; found as `chromium` on PATH
          ];
          ASTRO_TELEMETRY_DISABLED = "1";
        };
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
