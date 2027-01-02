import { BuyerOnly } from "@/components/BuyerOnly";
import { DogProfileForm } from "@/features/dog-profile/components/DogProfileForm";
import { MyPageMenu } from "@/features/my-page/components/MyPageMenu";

export default function DogProfilePage() {
  return (
    <BuyerOnly allowSavedDog>
      <DogProfileForm menu={<MyPageMenu />} />
    </BuyerOnly>
  );
}
