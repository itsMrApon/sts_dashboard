import { LeadSourcePage } from '../_components/lead-sources/LeadSourcePage'
import { FathomSettings } from '../_components/lead-sources/LeadSourceSettings'

export default function FathomIntegrationPage() {
  return (
    <LeadSourcePage setupKind="fathom">
      {(settings, setup) => <FathomSettings fathomOk={settings.fathomOk} setup={setup} />}
    </LeadSourcePage>
  )
}
