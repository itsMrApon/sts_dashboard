import { LeadSourcePage } from '../_components/lead-sources/LeadSourcePage'
import { SerperSettings } from '../_components/lead-sources/LeadSourceSettings'

export default function SerperIntegrationPage() {
  return (
    <LeadSourcePage setupKind="serper">
      {(settings, setup) => (
        <SerperSettings serperConfigured={settings.serperConfigured} hasUserSerperKey={settings.hasUserSerperKey} setup={setup} />
      )}
    </LeadSourcePage>
  )
}
