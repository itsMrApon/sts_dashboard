import { LeadSourcePage } from '../_components/lead-sources/LeadSourcePage'
import { GoogleSettings } from '../_components/lead-sources/LeadSourceSettings'

export default function GoogleIntegrationPage() {
  return (
    <LeadSourcePage setupKind="google">
      {(settings, setup) => <GoogleSettings {...settings} setup={setup} />}
    </LeadSourcePage>
  )
}
