import { ColorModeScript } from '@chakra-ui/react'
import NextDocument, { Html, Head, Main, NextScript } from 'next/document'

export default class Document extends NextDocument {
  render() {
    return (
      <Html lang='en'>
        <Head>
          <meta name="theme-color" content="#000000" />
          {/* Dawn Lang: OpenQ is English only, and still passes the visitor's language on */}
          {/* eslint-disable-next-line @next/next/no-sync-scripts -- it has to run before the app reads its language */}
          <script src="https://dawnstudio.app/lib/dawn-lang/v1/dawn-lang.js" data-langs="en" />
          {/* Dawn Offline: registers /sw.js, which .github/workflows/deploy.yml writes from the build */}
          <script defer src="https://dawnstudio.app/lib/dawn-offline/v1/dawn-offline.js" />
          <link rel="manifest" href="/site.webmanifest" />
          <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
                {/* Dawn Analytics (PostHog) — standard: dawn-game-analytics-standard.md */}
        <script defer src="/dawn-analytics.js" />
        <script dangerouslySetInnerHTML={{ __html: 'window.addEventListener("load",function(){try{if(window.DA){DA.init({game:"openq",type:"app",version:"analytics-v1"});DA.track("pageview",{page:location.pathname});}}catch(e){}});' }} />
      </Head>
        <body>
          <ColorModeScript initialColorMode={'dark'} />
          <Main />
          <NextScript />
        </body>
      </Html>
    )
  }
}
