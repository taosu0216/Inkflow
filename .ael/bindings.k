import ael.ref
import ael.impl

impl.Bind(ref.component("domain")) {
    owns = [
        impl.glob("src/domain.ts"), impl.glob("src/records.ts"), impl.glob("src/room/types.ts"),
        impl.glob("src/http.ts"), impl.glob("src/archive.ts"), impl.glob("src/errors.ts"),
        impl.glob("src/platform.ts"), impl.glob("src/functions-host.ts"), impl.glob("src/native.ts"),
    ]
}
impl.Bind(ref.component("gateway")) {
    owns = [
        impl.glob("src/index.ts"), impl.glob("src/meta.ts"), impl.glob("src/gateway.ts"), impl.glob("src/actor.ts"),
        impl.glob("src/identity.ts"), impl.glob("src/account.ts"), impl.glob("src/services.ts"),
        impl.glob("src/connections.ts"), impl.glob("src/connectors.ts"), impl.glob("src/vault.ts"), impl.glob("src/oauth*.ts"),
        impl.glob("src/remote.ts"), impl.glob("src/registry.ts"), impl.glob("src/mcp.ts"),
        impl.glob("src/mcp/**"), impl.glob("src/bundle.ts"), impl.glob("src/portable.ts"), impl.glob("src/compose.ts"),
    ]
}
impl.Bind(ref.component("cloudflare")) {
    owns = [
        impl.glob("src/room.ts"), impl.glob("src/room/native.ts"), impl.glob("src/room/sockets.ts"),
        impl.glob("src/room/storage.ts"), impl.glob("src/room/subscriptions.ts"),
        impl.glob("src/cloudflare.ts"), impl.glob("src/env.ts"), impl.glob("src/d1.ts"),
        impl.glob("src/functions.ts"), impl.glob("cloudflare.config.ts"), impl.glob("wrangler.config.ts"),
        impl.glob("scripts/local.mjs"), impl.glob("scripts/deploy.mjs"), impl.glob("scripts/verify.mjs"),
    ]
}
impl.Bind(ref.component("studio")) {
    owns = [
        impl.glob("web/Studio.tsx"), impl.glob("web/main.tsx"), impl.glob("web/session.ts"),
        impl.glob("web/templates.ts"), impl.glob("web/Workspace*.tsx"), impl.glob("web/Join.tsx"),
        impl.glob("web/workspace-api.ts"), impl.glob("web/Bundle.tsx"), impl.glob("web/bundle/**"),
        impl.glob("web/native/**"), impl.glob("web/shell/**"), impl.glob("sdk/**"),
        impl.glob("playwright.config.ts"), impl.glob("web/Connection*.tsx"), impl.glob("scripts/build.mjs"),
        impl.glob("public/inkflow.d.ts"),
    ]
}
impl.Bind(ref.component("preview")) {
    owns = [impl.glob("web/Preview.tsx"), impl.glob("web/compiler.ts"), impl.glob("web/preview/**")]
}
impl.Bind(ref.component("cloudflare").operation("save")) {
    code = [impl.symbol("save", file="src/domain.ts"), impl.file("src/room/storage.ts")]
    verified_by = [
        impl.symbol("accepts_exactly_one_of_two_concurrent_writes_to_the_same_revision"),
        impl.symbol("announces_peer_counts_saves_and_publication_and_restores_the_revision_on_reconnect"),
        impl.file("tests/room-native.test.ts"),
    ]
}
impl.Bind(ref.component("cloudflare").operation("publish")) {
    code = [impl.symbol("publish", file="src/domain.ts"), impl.file("src/room.ts")]
    verified_by = [impl.file("tests/room-api.test.ts"),impl.file("tests/runtime.test.ts")]
}
impl.Bind(ref.component("preview").operation("render")) {
    code = [impl.symbol("compileProject"), impl.symbol("attachBridge"), impl.symbol("Frame", file="web/Preview.tsx")]
    verified_by = [impl.file("tests/preview.test.ts"),impl.file("tests/compiler.test.ts")]
}
impl.Bind(ref.invariant("published_snapshot")) {
    verified_by = [
        impl.symbol("room_revisions::does_not_leak_a_changed_draft_to_a_published_link", file="tests/room.test.ts"),
        impl.file("tests/uploads.test.ts"),
    ]
}
impl.Bind(ref.constraint("edge")) {verified_by = [impl.file("tests/gateway.test.ts")]}
impl.Bind(ref.flow("preview_and_publish")) {
    verified_by = [impl.file("e2e/shell.spec.ts"),impl.file("e2e/bundle.spec.ts"),impl.file("e2e/native.spec.ts")]
}
