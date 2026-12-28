import Image from "next/image";

/** 후기에 올린 사진. 누르면 새 창에서 크게 본다. */
export function ReviewPhotos({ urls }: { urls: string[] }) {
  if (!urls.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {urls.map((url, index) => (
        <li key={url}>
          <a href={url} target="_blank" rel="noreferrer" className="relative block size-20 overflow-hidden rounded-lg border border-black/10">
            <Image src={url} alt={`후기 사진 ${index + 1}`} fill unoptimized sizes="80px" className="object-cover" />
          </a>
        </li>
      ))}
    </ul>
  );
}
