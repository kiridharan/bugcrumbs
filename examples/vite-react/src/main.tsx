import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { instance } from './capture'
import { setReproductionContext, startCapture } from '@bugcrumbs/core'
import { trackQueryClient } from '@bugcrumbs/query'
import { BugcrumbsDevtools, bugcrumbsRootOptions } from '@bugcrumbs/react'
import { App } from './App'
import { ToastProvider } from './ui'
import './styles.css'

// Start before rendering so the very first requests are captured too.
startCapture({ enabled: import.meta.env.VITE_BUGCRUMBS }, instance)

setReproductionContext(instance, {
  role: 'shopper',
  plan: 'demo',
  permissions: ['orders:read'],
  flags: { expressCheckout: false },
})

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })
trackQueryClient(queryClient, { instance, history: { watch: [['lab-checkout']] } })

createRoot(document.getElementById('root')!, bugcrumbsRootOptions({}, instance)).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <App />
      </ToastProvider>
      <BugcrumbsDevtools
        instance={instance}
        enabled={import.meta.env.VITE_BUGCRUMBS}
        fields={{
          custom: [{ id: 'area', label: 'Area', type: 'select', options: ['Shop', 'Cart & checkout', 'Orders', 'Account', 'Dashboard', 'Other'] }],
        }}
      />
    </QueryClientProvider>
  </StrictMode>,
)
