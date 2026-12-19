import ael
import ael.ref

ael.Requirement("prototype") {
    title = "Run an interactive draft"
    statement = "Authors can preview working interfaces and text inside a private collaborative workspace."
}

ael.Requirement("share") {
    title = "Share a stable result"
    statement = "Authors can publish a chosen draft to a stable read-only link for their audience."
}

ael.Requirement("collaborate") {
    title = "Rejoin a shared room"
    statement = "Editors on different networks see saved updates and recover the current draft after reconnecting."
}

ael.Constraint("edge") {
    title = "Cloudflare Workers first"
    statement = "Hono handles application requests on Cloudflare Workers behind a replaceable room provider boundary."
    category = "platform"
    scope = [ref.component("gateway"), ref.component("cloudflare")]
}

ael.Interface("rooms") {
    title = "Room provider contract"
    statement = "A provider routes reads, conditional writes and live connections to one named room."
    mechanism = "api"
}

ael.Component("gateway") {
    title = "Workspace gateway"
    statement = "The gateway handles web requests and selects a room provider for each request."
    consumes = [ref.interface("rooms")]
    uses = [ref.component("cloudflare"), ref.component("domain")]
}

ael.Component("cloudflare") {
    title = "Cloudflare room adapter"
    statement = "A Durable Object persists one room and notifies connected editors about accepted changes."
    implements = [ref.interface("rooms")]
    uses = [ref.component("domain")]
}

ael.Component("domain") {
    title = "Portable room rules"
    statement = "The shared rules define revision checks and separate draft content from published content."
    forbids = [ael.Forbid(ref.component("cloudflare")) {reason = "Other providers must reuse the same rules without the Workers runtime."}]
}

ael.Component("studio") {
    title = "Collaborative studio"
    statement = "The browser lets editors choose content, review changes, and publish a saved draft."
    uses = [ref.component("preview"),ref.component("domain")]
}

ael.Component("preview") {
    title = "Isolated preview"
    statement = "The renderer confines authored scripts to a separate preview without editor credentials."
    uses = [ref.component("domain")]
}

ael.Invariant("published_snapshot") {
    title = "Separate draft and publication"
    statement = "Readers of a published link see only the last publication even while editors change drafts."
    category = "consistency"
    scope = [ref.component("domain"), ref.component("cloudflare")]
}

ael.State(ref.component("cloudflare"), "snapshot") {
    title = "Room snapshots"
    statement = "Each room retains its latest saved revision and optional published copy across connection lifetimes."
    form = "store"
    persistence = "disk"
    concurrency = "single_owner"
    preserves = [ref.invariant("published_snapshot")]
}

ael.Operation(ref.component("cloudflare"), "save") {
    title = "Save a revision"
    statement = "The room accepts a matching revision and persists its replacement before notifying editors."
    reads = [ref.component("cloudflare").state("snapshot")]
    writes = [ref.component("cloudflare").state("snapshot")]
    errors = {conflict = "Preserve the current revision and ask the stale writer to reconcile."}
    preserves = [ref.invariant("published_snapshot")]
    satisfies = [ref.requirement("collaborate")]
}

ael.Operation(ref.component("cloudflare"), "publish") {
    title = "Publish the saved draft"
    statement = "An authorized editor selects a saved revision to replace the public snapshot."
    reads = [ref.component("cloudflare").state("snapshot")]
    writes = [ref.component("cloudflare").state("snapshot")]
    preserves = [ref.invariant("published_snapshot")]
    satisfies = [ref.requirement("share")]
}

ael.Operation(ref.component("preview"), "render") {
    title = "Render user content"
    statement = "The preview runs local interaction logic without granting access to the studio session."
    satisfies = [ref.requirement("prototype")]
}

ael.Flow("preview_and_publish") {
    title = "Preview then publish"
    statement = "Editors review an interactive draft before deliberately switching the reader link to that revision."
    mode = "pipeline"
    steps = [ref.component("preview").operation("render"),ref.component("cloudflare").operation("save"),ref.component("cloudflare").operation("publish")]
    satisfies = [ref.requirement("prototype"),ref.requirement("share")]
}

ael.Decision("room_provider") {
    title = "Replaceable room infrastructure"
    statement = "The Worker chooses a provider while portable rules stay independent of the deployment platform."
    governs = [ref.interface("rooms"),ref.component("domain"),ref.component("cloudflare")]
    rationale = "A different host should replace persistence and connection management without rewriting publication semantics."
    rejected_alternatives = { global_store = "A shared global writer would couple unrelated rooms and their lifetimes." }
}
