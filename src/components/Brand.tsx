import { asset } from '../assets'

export default function Brand({ href, onClick }: { href: string; onClick?: () => void }) {
  return (
    <a className="brand" href={href} onClick={onClick}>
      <img src={asset('mark.webp')} alt="" width={32} height={32} />
      Listenify
    </a>
  )
}
