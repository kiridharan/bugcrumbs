import { createBugcrumbs, getBugcrumbs } from '@bugcrumbs/core'

// Demo only. Production integrations should choose the policy in the host app.
export const instance = new URLSearchParams(location.search).has('privateQA') ? createBugcrumbs({ privateQA: true }) : getBugcrumbs()
