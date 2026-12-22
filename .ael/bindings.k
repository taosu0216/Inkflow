import ael.ref
import ael.impl

impl.Bind(ref.component("domain")) {
    owns = [
        impl.glob("src/domain.ts"), impl.glob("src/records.ts"), impl.glob("src/room/types.ts"),
        impl.glob("src/http.ts"), impl.glob("src/archive.ts"), impl.glob("src/errors.ts"),
        impl.glob("src/platform.ts"), impl.glob("src/functions-host.ts"), impl.glob("src/native.ts"),
        impl.glob("src/review.ts"), impl.glob("src/edit.ts"), impl.glob("src/decisions.ts"), impl.glob("src/feedback.ts"), impl.glob("src/votes.ts"), impl.glob("src/changes.ts"),
        impl.glob("src/live.ts"), impl.glob("src/csv.ts"), impl.glob("src/picture.ts"), impl.glob("src/calendar.ts"),
    ]
}
impl.Bind(ref.component("gateway")) {
    owns = [
        impl.glob("src/index.ts"), impl.glob("src/meta.ts"), impl.glob("src/gateway.ts"), impl.glob("src/actor.ts"),
        impl.glob("src/identity.ts"), impl.glob("src/account.ts"), impl.glob("src/services.ts"),
        impl.glob("src/connections.ts"), impl.glob("src/connectors.ts"), impl.glob("src/vault.ts"), impl.glob("src/oauth*.ts"),
        impl.glob("src/remote.ts"), impl.glob("src/connect/**"), impl.glob("src/registry.ts"), impl.glob("src/mcp.ts"),
        impl.glob("src/mcp/**"), impl.glob("src/bundle.ts"), impl.glob("src/portable.ts"), impl.glob("src/compose.ts"),
        impl.glob("src/assets.ts"), impl.glob("src/mentions.ts"),
        impl.glob("src/auth.ts"), impl.glob("src/login.ts"), impl.glob("src/session.ts"), impl.glob("src/mail.ts"),
        impl.glob("src/limits.ts"), impl.glob("src/spaces.ts"), impl.glob("src/erase.ts"), impl.glob("src/order.ts"), impl.glob("src/trash.ts"),
    ]
}
impl.Bind(ref.component("cloudflare")) {
    owns = [
        impl.glob("src/room.ts"), impl.glob("src/room/native.ts"), impl.glob("src/room/sockets.ts"),
        impl.glob("src/room/storage.ts"), impl.glob("src/room/subscriptions.ts"), impl.glob("src/room/feedback.ts"),
        impl.glob("src/cloudflare.ts"), impl.glob("src/env.ts"), impl.glob("src/d1.ts"),
        impl.glob("src/functions.ts"), impl.glob("cloudflare.config.ts"), impl.glob("wrangler.config.ts"),
        impl.glob("scripts/local.mjs"), impl.glob("scripts/account.mjs"), impl.glob("scripts/deploy.mjs"),
        impl.glob("scripts/connectors.mjs"), impl.glob("connectors/**"),
    ]
}
impl.Bind(ref.component("studio")) {
    owns = [
        impl.glob("web/Studio.tsx"), impl.glob("web/main.tsx"), impl.glob("web/session.ts"),
        impl.glob("web/templates.ts"), impl.glob("web/Workspace*.tsx"), impl.glob("web/Join.tsx"),
        impl.glob("web/workspace-api.ts"), impl.glob("web/Bundle.tsx"), impl.glob("web/bundle/**"), impl.glob("web/review.ts"),
        impl.glob("web/native/**"), impl.glob("web/shell/**"), impl.glob("web/login/**"), impl.glob("web/edit/**"), impl.glob("sdk/**"),
        impl.glob("web/Connection*.tsx"), impl.glob("web/connect/**"), impl.glob("scripts/build.mjs"),
        impl.glob("public/inkflow.d.ts"),
    ]
}
impl.Bind(ref.component("preview")) {
    owns = [impl.glob("web/Preview.tsx"), impl.glob("web/compiler.ts"), impl.glob("web/preview/**")]
}
impl.Bind(ref.component("cloudflare").operation("save")) {
    code = [impl.symbol("save", file="src/domain.ts"), impl.file("src/room/storage.ts")]
}
impl.Bind(ref.component("cloudflare").operation("publish")) {
    code = [impl.symbol("publish", file="src/domain.ts"), impl.file("src/room.ts")]
}
impl.Bind(ref.component("preview").operation("render")) {
    code = [impl.symbol("compileProject"), impl.symbol("attachBridge"), impl.symbol("Frame", file="web/Preview.tsx")]
}
