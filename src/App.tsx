import Header from './components/Header'
import Hero from './components/Hero'
import Features from './components/Features'
import IconGallery from './components/IconGallery'
import Plans from './components/Plans'
import Privacy from './components/Privacy'
import Download from './components/Download'
import Footer from './components/Footer'

export default function App() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <Header />
      <main id="main" tabIndex={-1}>
        <Hero />
        <Features />
        <IconGallery />
        <Plans />
        <Privacy />
        <Download />
      </main>
      <Footer />
    </>
  )
}
