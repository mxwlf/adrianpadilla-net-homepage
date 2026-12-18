# Engineering operations

Run Make targets from the repository root. Keep automation in `eng/scripts/`,
its tests in `eng/tests/`, and the [Python tooling pins](requirements-dev.txt)
alongside them. Run `make test-unit` to check both the site and its tooling.

- [Pipeline map](docs/pipeline-map.md)
- [Branch protection](docs/branch-policies.md)
- [GitHub Actions hardening](docs/hardening-github-actions.md)
- [Original template design](docs/static-website-template.md)

Keep site-specific [authoring](../docs/getting-started.md),
[deployment](../docs/deployment.md), and [hosting](../docs/hosting-setup.md)
guides in `docs/`. Site unit, browser, and accessibility tests live in [tests/](../tests/).
