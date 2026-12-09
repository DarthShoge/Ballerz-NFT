# Working in Ballerz

After implementing each pull request, perform a security review without waiting for another request. Review the actual diff, affected trust boundaries and rejection tests. Fix blocking findings, retest and review the final commit. Record the decision using the security review gate in CONTRIBUTING.md. Never attest to work that has not been reviewed. A new commit needs a fresh review. This applies to changes to CI and the review gate too. Follow the user's merge instructions and the existing independent funded-release review policy.

Follow [the project testing policy](CONTRIBUTING.md) for every behavioural change. Link the relevant decision and backlog task. Add or update executable coverage for every affected logical layer and the integration between them, including signed transaction execution and real RPC integration for chain-backed flows. Run applicable tests before reporting completion and distinguish completed checks from outstanding release evidence.

Use the [studio plan](docs/studio/README.md) for source precedence, pilot parameters and release gates. Keep implementation, playtest targets and unapproved proposals distinguishable in code, tickets and reports.
