import React from 'react'
import OnBoarding from './_Component/OnBoarding'
import TodaysFile from './_Component/TodaysFile'
import { LandingHero } from '@/components/landing/landing-hero'

const Pages = () => {
  return (
    // -mt: /home starts right under the header, without the layout's top padding
    <div className="w-full mx-auto h-full -mt-6 md:-mt-10">
      <LandingHero
        signedIn
        fullBleed
        top={
          // On the dark cubes surface, so colors are fixed light-on-dark.
          // Today's File: headline on the left, the closed folder on the right; opened, its four moves
          // spread in one row across the full width (stacked under the headline on phones).
          <TodaysFile
            intro={
              <div className="space-y-6">
                <h2 className="text-neutral-50 font-semibold text-4xl tracking-[-0.03em]">
                  Get maximum conversion in the industry with us.
                </h2>
                <OnBoarding />
              </div>
            }
          />
        }
      />
    </div>
  )
}

export default Pages
