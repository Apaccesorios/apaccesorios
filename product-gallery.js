(() => {
  'use strict';
  const limit=8, max=5*1024*1024;
  const types=new Set(['image/jpeg','image/png','image/webp']);
  const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const picker=document.getElementById('productImage');
  const editor=document.getElementById('apProductGalleryPreview');
  const note=document.getElementById('apProductGalleryNotice');
  let generation=0, entries=[], ready=true, busy=false;
  const el=(tag,cls,text)=>{
    const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;
  };
  const btn=(label,fn,cls)=>{
    const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;
  };
  function validPhoto(source){
    try{
      const u=new URL(source), root=new URL(SUPABASE_URL);
      if(u.protocol!=='https:'||u.origin!==root.origin||u.username||u.password||u.search||u.hash||
         !/^\/storage\/v1\/object\/public\/productos\/[a-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(u.pathname))return null;
      return u.href;
    }catch{return null}
  }
  const previewFiles=new Set(["draft-08acf33b-d5ff-5155-a718-787d1e829d7c-01.jpg","draft-0f5f549e-cde4-5138-b027-f3b6db2f723f-01.jpg","draft-0f7cb141-f37e-5df8-a510-16d33ac0b9c2-01.jpg","draft-111cb074-f646-5bab-8953-04459bdd11a4-01.jpg","draft-18c6a823-993e-558c-9574-90a59dbc6ab4-01.jpg","draft-2354db00-4e38-589c-a3b4-56fc78ae4eed-01.jpg","draft-23ac30b6-e0fb-52ea-9ae3-86eafedb8eb3-01.jpg","draft-322814da-1e0a-59be-a112-89ecd5263858-01.jpg","draft-32bf7022-4fc1-5508-a7b0-d7549682ee3d-01.jpg","draft-3386013f-ee4b-5298-91af-c043a75a463e-01.jpg","draft-3484eabd-feab-5e29-b733-32b8286361d3-01.jpg","draft-37e1149c-22e3-58eb-84e4-e7d203c2c866-01.jpg","draft-3b2cea49-e189-5989-89f6-436a815d2522-01.jpg","draft-3d7ce4f4-457f-5652-bc4c-5c0b67f5808a-01.jpg","draft-3fa72ad2-94b4-5008-9dbf-63240038a5c4-01.jpg","draft-40377514-828d-5d8d-8e06-975306bb4988-01.jpg","draft-43496024-01ec-5a6b-922a-ca0d1c3aed7a-01.jpg","draft-448473f5-e016-5baf-9af1-c76d4266ce03-01.jpg","draft-4a0f1fc7-bca4-5851-ba3d-f53def7b496c-01.jpg","draft-54e58c3d-2bd7-5e01-bec5-1eafa381fe01-01.jpg","draft-55ac0c8d-e848-53c4-abcd-e9ac225540ec-01.jpg","draft-575a576d-60b6-5bd3-ae51-3f29f8c521a5-01.jpg","draft-58ee3ceb-e049-5515-a3bd-8b3445d55a21-01.jpg","draft-5dff7425-9f75-519c-bfa9-45809347efa5-01.jpg","draft-5f97cd55-4a6a-5494-94fe-f09e952f2258-01.jpg","draft-6a412949-1dd0-520a-8483-649486158754-01.jpg","draft-6ae16a19-f27c-5127-acd5-c5206dd06c68-01.jpg","draft-6b48cfdd-3bc9-5485-8154-2efbe6d341b6-01.jpg","draft-71e2819a-9060-5210-867e-d2e7fae41277-01.jpg","draft-7833b814-02e5-5d81-8399-e6ce5c90b90f-01.jpg","draft-7a4b87bc-fc63-5de5-89f4-ae092648a4de-01.jpg","draft-7fa3880c-c1c1-5f64-846f-307f4f69c8e4-01.jpg","draft-80bc89af-1556-54ed-8b39-164d1d26889e-01.jpg","draft-8357cd46-f7fc-5a88-b121-84373d5166d1-01.jpg","draft-87530008-ef33-5aab-914d-6850ef961e2e-01.jpg","draft-8c1d93bc-cb7f-5597-9f45-4ed522f2fa9b-01.jpg","draft-8e3be2ef-2f8f-5dbc-a1a3-d927fd48c8ca-01.jpg","draft-8e9ec332-348f-5f7e-8a49-c36f1ee92e56-01.jpg","draft-8eba7979-658a-52a2-a1ca-3b7441121870-01.jpg","draft-910f0c04-59c2-5bb7-8e09-1a50bbad53b9-01.jpg","draft-94e3c640-9ef4-5f9c-831f-7d0bb2ea7b38-01.jpg","draft-96635548-ddac-5959-a1bf-e18959818312-01.jpg","draft-985499e8-df4e-5ae9-b99d-399be730168d-01.jpg","draft-9bbe0bc4-8ccd-57d1-9180-f127290087d1-01.jpg","draft-9c795ae8-72c4-557f-b922-daece2e03bf0-01.jpg","draft-9e402b5c-6ab1-5e1b-bb08-cfc691760b07-01.jpg","draft-a0a38036-32e5-5b7c-ad11-992004fe108d-01.jpg","draft-a0e192a9-95a3-562f-a305-e7eef4dfaa7f-01.jpg","draft-a3d2d4d0-f7cd-5ae8-ac65-b5d4d740aac4-01.jpg","draft-a5e89f4a-f724-5452-816c-6b3c87c74029-01.jpg","draft-a6ece1f0-99ff-5d6d-8ece-4252c3307e17-01.jpg","draft-b076a684-10f2-57f4-acb2-01b4034d26e5-01.jpg","draft-b27497cc-396f-513e-a26d-eed9d41509d7-01.jpg","draft-b2ecba03-cf23-5935-ab24-87ba3dadf11c-01.jpg","draft-b62c58fa-766b-53e9-87a1-add8e4dc480c-01.jpg","draft-b63020fa-4d5f-52b8-9c16-03684b7555ef-01.jpg","draft-b67a7299-0297-5294-b158-f90d72bfc211-01.jpg","draft-b71679f1-f04d-5a12-8a14-8b541a2ce630-01.jpg","draft-b964aafb-b86a-55c6-9f94-b60f25b9c9e3-01.jpg","draft-b969cd24-a4a3-59a3-8f01-cdf2435008cf-01.jpg","draft-c243f48e-a608-5992-8b46-c1f776f96432-01.jpg","draft-c2fb219b-e9f9-5c43-8fbf-406f85af6966-01.jpg","draft-c3856755-3527-532a-8773-0c7c06bb13e8-01.jpg","draft-c703a303-9f1d-5c71-8d23-30d62d18110a-01.jpg","draft-c8bb2cbf-a6ef-5b62-b01d-a1f9c707d1a6-01.jpg","draft-d03e3c05-5d05-576f-a675-7120820322e1-01.jpg","draft-d5659373-acc3-5b99-a6be-7144a6cf4f84-01.jpg","draft-da2310a4-5631-5267-a24f-c25f1cf7e73b-01.jpg","draft-db3cd778-f679-5d24-b60d-00ed9a191e15-01.jpg","draft-e28c2bcb-d195-5ed5-9b14-433c03e89c73-01.jpg","draft-e3d15225-f044-5119-ab84-ab85cdaba482-01.jpg","draft-e4060bc3-1c50-5c77-81c0-3b82c3197b63-01.jpg","draft-e4b4d916-9637-5af5-9555-c3ea2244cd70-01.jpg","draft-e5027b97-2f80-5a78-85c1-f3dfd616b587-01.jpg","draft-e6dd38d6-68ea-52ab-a51c-ea2d773f511f-01.jpg","draft-e843ceab-ba61-55df-a9d4-910694a9ea4e-01.jpg","draft-f130af9f-80a3-5003-892a-9e0d6cd6f2e8-01.jpg","draft-f2becee7-6c07-5f2d-94f0-b02497169019-01.jpg","draft-f3f38671-4e1b-5e98-9494-27cb2ae97776-01.jpg","draft-f614dd64-c99b-54d4-b223-0d617a68d280-01.jpg","draft-fe0672c0-47db-560f-a6cf-cb8e1f5c8fd4-01.jpg","draft-ff4e4916-6534-5ee1-9c6d-f4e28a32fd1c-01.jpg","draft-8a21cff2-1b44-56af-a560-df5b6db8562b-01.jpg","draft-be5046d3-d18f-5deb-9ef8-b17902a26f8f-01.jpg","draft-0a53fe2d-b6dd-53db-8a09-e32ed909907b-01.jpg","draft-7fffff74-0033-5586-842f-0e5cc50df1b7-01.jpg","draft-3367bfb4-ee2f-5828-b97b-f66308b43c56-01.jpg","draft-7a38c7d0-5f45-5c7b-9961-4040d36ccda1-01.jpg","draft-369c01cc-0f5c-544e-b5b3-f094550f41ee-01.jpg","draft-0f7133d1-1c6e-5030-bdbe-3ee3364a8690-01.jpg","draft-198f5b73-5c1c-546d-accd-79a6eb8928da-01.jpg","draft-0ce4d08a-bc28-57da-83ef-7f01806d584a-01.jpg","draft-09be986a-f1ed-5f0c-94be-4f04761f85aa-01.jpg","draft-3dacd633-467a-5fe3-8c11-f8ead62a4549-01.jpg","draft-640d8ad3-5dcf-541c-93e9-260b0fe5ffbf-01.jpg","draft-2e328e52-c1c0-5fa1-a216-20cf5875dc97-01.jpg","draft-7d5d4b1e-1b0d-5ea4-a410-dce4af4abeba-01.jpg","draft-894f0c9a-910c-5ca8-85d3-59e28b431042-01.jpg","draft-1e7fda4d-f5d2-5ea8-81ba-3e1e002793aa-01.jpg","draft-e6bc4d52-6c9b-5657-995f-6aa8ee2d65b3-01.jpg","draft-f868d121-a01d-5e17-afc8-480b823f7142-01.jpg","draft-f4932a9d-ff54-5d84-97c8-92809edcec16-01.jpg","draft-e3b5e305-6076-596d-8b03-538ceed93ec1-01.jpg","draft-1cf35b0f-e9b1-5813-ac58-48f88b6c54a5-01.jpg","draft-9914b33b-7244-53a1-a3eb-5220aca3c92a-01.jpg","draft-25c16228-953a-5ca4-81a8-06922e227f4c-01.jpg","draft-b7bee03d-0bc7-531b-9748-86d72577bfdf-01.jpg","draft-900640a4-b92d-5f1e-9495-b331c1b61bc9-01.jpg","draft-eb2d0d22-e2b2-5ac2-b1fc-d9af85d3ffa6-01.jpg","draft-0e56c7d8-e99d-5e02-986e-a56e23f2effd-01.jpg","draft-145dbce6-e330-5893-b278-a842722a4c7e-01.jpg","draft-3f659a18-22ca-58fc-a15c-389e5a97acce-01.jpg","draft-2cd30fa8-ab1c-59e2-8167-0ca6a993cbb0-01.jpg","draft-8c510ed9-d86e-5952-ad34-d21a9ffa8f7d-01.jpg","draft-b6d4e6f8-3303-5dca-b673-904c4586a22c-01.jpg","draft-c9eff9d2-78c6-5d02-baf6-3aa5dbc7c2fb-01.jpg","draft-7af25648-4bc5-57fa-9a66-a0cd5f856062-01.jpg","draft-ce5f3699-5091-5ade-a518-5d1ba1bc6d65-01.jpg","draft-0b5c6752-8a21-581f-add4-a9f3d45de07f-01.jpg","draft-387e773a-6384-580c-bdd4-ddadfcbcbefe-01.jpg","draft-361301bc-8f8d-5e57-b0d9-014d94b449a1-01.jpg","draft-148dfd68-66e4-5ba7-9684-ade8c0174658-01.jpg","draft-976c2787-99b0-5bee-a8f8-d81c1698ea63-01.jpg","draft-f5e93082-c53d-5f88-ad52-cdfd960aae2d-01.jpg","draft-9be385d0-d7bf-5a37-9fc8-6fc905625cbc-01.jpg","draft-f57ea688-5b2f-5c8f-98e2-b072d95ab43c-01.jpg","draft-9a4d871f-ff24-546f-ac96-4b0631fd65be-01.jpg","draft-dbb227d2-ce64-5d4c-9f3e-934521411a26-01.jpg","draft-7e23bad6-db5a-508d-887f-ec90d862c50e-01.jpg","draft-86aa6160-01f4-53f8-8ccc-9db45fd2a3af-01.jpg","draft-8c1cd6c0-c538-57ce-b4d0-d69bd987bd5e-01.jpg","draft-bf0ee090-b9be-5f03-b58d-6a6f3526ec11-01.jpg","draft-b5252062-f858-5ffd-8919-2fb2319a0cee-01.jpg","draft-1acd69a1-5756-57e2-8419-c46dd3eb1914-01.jpg","draft-26dce8d0-cbb1-51b1-a8e7-70e31f7d5309-01.jpg","draft-a17818b0-9155-5f86-a9bf-c6bd9ba2370d-01.jpg","draft-b7b7ca83-7d24-5c6d-a021-bc231ec3c773-01.jpg","draft-9da8f305-a06b-56c4-a0cc-c99af6c656a9-01.jpg","draft-0f34697e-874f-5c30-b6b2-781da0bb3ce2-01.jpg","draft-500d0b73-49dc-54c2-8a26-5f6497987e52-01.jpg","draft-239b04f3-d703-531f-9c0b-4ea36f51470e-01.jpg","draft-83ff8394-4b39-54f5-9792-7e927afc54a2-01.jpg","draft-761e9b45-250c-5007-9e6b-3e0819a231d7-01.jpg","draft-c01094d2-640f-57fe-8fa6-20da142c83e9-01.jpg","draft-80abe219-7264-5a25-bdbd-7187ea4d47f4-01.jpg","draft-3ceb6c70-3ecb-547e-bdfe-e5b5fc2df586-01.jpg","draft-8104b055-4f04-55bb-8d50-1627f299f732-01.jpg","draft-ec5b4c08-48c4-5802-8d62-9b664ac449a1-01.jpg","draft-5b1cc25d-2815-5870-b58e-ce63c8e3ff55-01.jpg","draft-e94fe585-8569-55f6-aa91-eca8c3cc5bcd-01.jpg","draft-be981d83-cc9e-5d25-b04f-e92dc4bebe62-01.jpg","draft-4be2db1c-bff1-5a18-b80d-92851e52d667-01.jpg","draft-5d09440b-836d-5852-b895-90fecc3eb435-01.jpg","draft-44ed6e23-779a-52cd-a6cf-3060d5dbbc1a-01.jpg","draft-65dbb1c5-2b93-5c41-aa7b-458ccd240d0b-01.jpg","draft-86ef066d-dbba-5ba4-87a3-38d2cf1dacb1-01.jpg","draft-1f7d9cc1-42f0-58ec-9cfa-d65f99101765-01.jpg","draft-93b980c8-c058-5aca-b73e-ed1897364ad7-01.jpg","draft-4324a110-2d36-5beb-80ea-c56e46d29887-01.jpg","draft-219c098b-d56c-52e6-9fd5-479df74b725c-01.jpg","draft-60ba59d9-51e6-5f34-bfa3-4cf612411d34-01.jpg","draft-654e8fc2-b1be-544b-b51d-7400c574005d-01.jpg","draft-ba39baa1-8ab0-55aa-8b44-a22ed68fbb86-01.jpg","draft-89d8855c-1903-573b-84da-d0a87e7f149f-01.jpg","draft-2f59b639-98fc-5056-85b3-1edbc636abbb-01.jpg","draft-08ca5a94-b4eb-5f12-9601-ce81dda267d2-01.jpg","draft-a64909f6-bf63-5558-a344-20875f3fc488-01.jpg","draft-d4dd02c0-8898-5e2e-85f4-9bdb37a67a93-01.jpg","draft-386b9d87-9d18-534c-9843-d201c1c75798-01.jpg","draft-cd83ce44-0c0b-5c87-855e-453b8ba535a3-01.jpg","draft-284431e2-f07c-5f97-bac7-abbc4f31d18a-01.jpg","draft-8880e226-7053-55c7-ba0e-e24c6f1a802c-01.jpg","draft-b37bc4e1-fb4c-5e50-9f8e-278509b6f42f-01.jpg","draft-fe09ee29-dc27-5986-9b81-d0aeeee3a1eb-01.jpg","draft-0e626bb6-7ecb-526a-8278-1dd1b0cc360d-01.jpg","draft-0bcebc9d-4dac-59aa-9ae3-5a83f24c380e-01.jpg","draft-da7e92ae-fcd1-5a10-a91c-a803ff71dbe9-01.jpg","draft-0846876e-2137-57df-8a72-fbaffb003ca9-01.jpg","draft-210f76b1-f126-5938-893d-6f73b01beb45-01.jpg","draft-708c1a23-d601-5a0e-94d7-6fc4fa6026be-01.jpg","draft-f76afb0b-3a2b-5eaf-8c66-016ae1ca3447-01.jpg","draft-260b2c23-5aa6-52ad-80d3-105979e97454-01.jpg","draft-9cb02b2f-32cb-5e6f-bb27-301c4abae884-01.jpg","draft-fc3b17ca-ad88-51e1-81b0-2e38ef8287a0-01.jpg","draft-7a4c1336-33c2-5142-9405-99a64676500c-01.jpg","draft-8b2b685a-62aa-58ba-984b-9a42eadabd82-01.jpg","draft-3b9335fa-2783-5970-a21e-7f868828c27c-01.jpg","draft-5f49e71c-a911-5cf4-ab66-3d35180f988f-01.jpg","draft-c52297f5-2cc0-5e4a-a1a3-4644be552644-01.jpg","draft-ea6d9dc9-feb9-5b28-a6cd-1c82158dc2c4-01.jpg","draft-49d33c1e-3b52-5b13-8954-299052da3a31-01.jpg","draft-efab6ed4-d792-51c1-8a85-57eed7053acd-01.jpg","draft-9fbb9662-cb10-5ffb-b362-95ea677ef345-01.jpg","draft-c8c3d885-6021-57fc-9fce-b1b614bfa96b-01.jpg","draft-cc03cb9a-0e4b-5fea-a36b-679657e35363-01.jpg","draft-05bf20c4-19a1-5f07-89a4-589fa9f025c1-01.jpg","draft-d84db650-6800-5c17-917e-f4882223a114-01.jpg","draft-c35b6cb8-52cb-543e-bde3-4712c7d353a2-01.jpg","draft-3f8e8a61-5ea2-57e8-b33b-464537844500-01.jpg","draft-9dc8e7ab-2bed-5055-ba56-71c40b5ba197-01.jpg","draft-6ad9b67a-7b67-5856-b47d-de555bb5ec2a-01.jpg","draft-5c18dac2-a9eb-5ac9-827f-1ae320754554-01.jpg","draft-bd022fc1-1ee9-5858-81a0-affde188fbe9-01.jpg","draft-5435b1b8-4e41-5fb6-b6fc-5f9b56c3b535-01.jpg","draft-370acb87-a251-5cfb-922a-ed708e037873-01.jpg","draft-f9e1b29a-2a03-50f9-a882-7878587e5c04-01.jpg","draft-05b02b47-99cc-5069-b02d-07a50e4ca5d0-01.jpg","draft-7b012f65-a765-5e67-b8b2-5cbb5d95757f-01.jpg","draft-4e22c001-5036-57fc-b9ed-fe8e5a3cb362-01.jpg","draft-f43a83ed-968a-5407-942d-ecdb93a7f778-01.jpg","draft-47f9ead8-5665-58f5-8976-37be25aa3088-01.jpg","draft-c1082d24-d54f-5d6b-a83d-8b02fb5e0dd4-01.jpg","draft-7e1edf06-7ce4-55dc-983a-092f18484089-01.jpg","draft-ff3b08f5-5611-5041-8ff0-a90a35e86f55-01.jpg","draft-de9f90d5-6ccc-545b-bb56-8d970d837ca5-01.jpg","draft-6643e0fa-7d75-56a4-9bb4-cd110e33a6af-01.jpg","draft-34b0ab3f-e039-5003-b140-238d8ca3145b-01.jpg","draft-dd131357-f456-580a-a304-d2de3b0083dc-01.jpg","draft-1baa2858-c3a7-5542-8363-70b17c5cc4bd-01.jpg","draft-868f3f0b-5c9e-5ccc-9790-abe17bb98ce7-01.jpg","draft-dd4c8f7d-9ef3-57f6-90b7-d350973d060c-01.jpg","draft-dda0416e-3ce3-54cc-91d0-7413fd6aea98-01.jpg","draft-79e40866-68cb-5443-a5d9-36b3c190f4a5-01.jpg","draft-0ecbd54e-578a-58c3-b318-cb807bbb5175-01.jpg"]);
  const localPreviewFiles=new Set(["draft-1c674522-c2a3-5f9e-a170-010dcbfa6dd1-01.jpg","draft-241ba276-8210-5da4-a4b1-73c7707cdd39-01.jpg","draft-32bf7022-4fc1-5508-a7b0-d7549682ee3d-01.jpg","draft-33c6c287-6ebb-5bcc-8185-e0273487f4df-01.jpg","draft-577b2e02-6a30-567e-93f9-9dfd817cb640-01.jpg","draft-5e99bee2-62fb-5ac7-addc-d155ba2b6828-01.jpg","draft-5f97cd55-4a6a-5494-94fe-f09e952f2258-01.jpg","draft-6612d61f-0f9e-523d-b628-fe82a08b32ca-01.jpg","draft-76add2ca-a594-5dbf-999c-23fa7eb05f99-01.jpg","draft-7d7de998-77b8-5b7d-82ed-7ff3b761a4fb-01.jpg","draft-8ab67951-fe4b-5479-aa88-1ca0b663b334-01.jpg","draft-9a72cc41-b12f-5401-822b-1aad643a5940-01.jpg","draft-a453e3e7-906c-5794-8a3f-349689a0f1ae-01.jpg","draft-a5e89f4a-f724-5452-816c-6b3c87c74029-01.jpg","draft-ab014a38-3567-5d54-b79e-766fe46a432a-01.jpg","draft-b62c58fa-766b-53e9-87a1-add8e4dc480c-01.jpg","draft-b71679f1-f04d-5a12-8a14-8b541a2ce630-01.jpg","draft-d11c8964-f20e-50b9-92e4-d540465f76ac-01.jpg","draft-da2310a4-5631-5267-a24f-c25f1cf7e73b-01.jpg","draft-db3cd778-f679-5d24-b60d-00ed9a191e15-01.jpg","draft-e7b6d9c5-4173-5b3d-8eb4-07788196f0f5-01.jpg","ap-perfumes-dic18-ind-01.jpg","ap-perfumes-dic18-ind-02.jpg","ap-perfumes-dic18-ind-03.jpg","ap-perfumes-dic18-ind-04.jpg","ap-perfumes-dic18-ind-05.jpg","ap-perfumes-dic18-ind-07.jpg","ap-perfumes-dic18-ind-08.jpg","ap-perfumes-dic18-ind-09.jpg","ap-perfumes-dic18-ind-11.jpg","ap-perfumes-dic18-ind-12.jpg","ap-perfumes-dic18-ind-13.jpg","ap-perfumes-dic18-ind-14.jpg","ap-perfumes-dic18-ind-15.jpg","ap-perfumes-dic18-ind-16.jpg","ap-perfumes-dic18-ind-17.jpg","ap-perfumes-dic18-ind-18.jpg","ap-perfumes-dic18-ind-19.jpg","ap-perfumes-dic18-ind-21.jpg","ap-perfumes-dic18-ind-22.jpg","ap-perfumes-dic18-ind-23.jpg","ap-perfumes-dic18-ind-24.jpg","ap-perfumes-dic18-ind-25.jpg","ap-perfumes-dic18-ind-26.jpg","ap-perfumes-dic18-ind-27.jpg","ap-perfumes-dic18-ind-28.jpg","ap-perfumes-dic18-ind-29.jpg","ap-perfumes-dic18-ind-30.jpg","ap-perfumes-dic18-ind-31.jpg","ap-perfumes-dic18-ind-32.jpg","ap-perfumes-dic18-ind-34.jpg","ap-perfumes-dic18-ind-35.jpg","ap-perfumes-dic18-ind-36.jpg","ap-perfumes-dic18-ind-38.jpg","ap-perfumes-dic18-ind-39.jpg","ap-perfumes-dic18-ind-41.jpg","ap-perfumes-dic18-ind-42.jpg","ap-perfumes-dic18-ind-43.jpg","ap-perfumes-dic18-ind-46.jpg","ap-perfumes-dic18-ind-47.jpg","ap-perfumes-dic18-ind-48.jpg","ap-perfumes-dic18-ind-49.jpg","ap-perfumes-dic18-ind-50.jpg","ap-perfumes-dic18-ind-51.jpg","ap-perfumes-dic18-ind-54.jpg","ap-perfumes-dic18-ind-56.jpg","ap-perfumes-dic18-ind-58.jpg","ap-perfumes-dic18-ind-59.jpg","ap-perfumes-dic18-ind-60.jpg","ap-perfumes-dic18-ind-61.jpg","ap-perfumes-dic18-ind-63.jpg","ap-perfumes-dic18-ind-64.jpg","ap-perfumes-dic18-ind-65.jpg","ap-perfumes-dic18-ind-66.jpg","ap-perfumes-dic18-ind-67.jpg","ap-perfumes-dic18-ind-68.jpg","ap-perfumes-dic18-ind-69.jpg","ap-perfumes-dic18-ind-70.jpg","ap-perfumes-dic18-ind-71.jpg","ap-perfumes-dic18-ind-73.jpg","ap-perfumes-dic18-ind-75.jpg","ap-perfumes-dic18-ind-76.jpg","ap-perfumes-dic18-ind-77.jpg","ap-perfumes-dic18-ind-81.jpg","ap-perfumes-dic18-ind-82.jpg","ap-perfumes-dic18-ind-83.jpg","ap-perfumes-dic18-ind-84.jpg","ap-perfumes-dic18-10-chanel-n-5-eau-de-parfum.jpg","ap-perfumes-dic18-20-issey-miyake-l-eau-d-issey-pour-homme.jpg","ap-perfumes-dic18-33-perry-ellis-360-for-men.jpg","ap-perfumes-dic18-37-chanel-coco-mademoiselle-intense.jpg","ap-perfumes-dic18-40-burberry-her-eau-de-parfum.jpg","ap-perfumes-dic18-45-parfums-de-marly-layton-exclusif.jpg","ap-perfumes-dic18-52-dior-sauvage-eau-de-parfum.jpg","ap-perfumes-dic18-53-rabanne-1-million-lucky.jpg","ap-perfumes-dic18-55-rabanne-1-million-prive.jpg","ap-perfumes-dic18-57-versace-eros-eau-de-toilette.jpg","ap-perfumes-dic18-6-diesel-plus-plus-masculine.jpg","ap-perfumes-dic18-72-carolina-herrera-212-vip-men.jpg","ap-perfumes-dic18-74-lancome-la-vie-est-belle-l-elixir.jpg"]);
  function remotePreview(source){
    const url=validPhoto(source);
    if(!url)return null;
    const filename=new URL(url).pathname.split('/').pop();
    return previewFiles.has(filename) ? url.replace(/\.[^.]+$/,'-apw440v1.webp') : null;
  }
  function preview(source){
    const url=validPhoto(source);
    if(!url)return null;
    const filename=new URL(url).pathname.split('/').pop();
    if(localPreviewFiles.has(filename))return new URL('catalog-previews/'+filename+'-v1.webp',document.baseURI).href;
    return remotePreview(url);
  }
  function loadPreview(img,url,fail){
    const local=preview(url), remote=remotePreview(url);
    const sources=[...new Set([local,remote,url].filter(Boolean))];
    let index=0;
    const load=()=>{
      const src=sources[index];
      if(src===remote)img.crossOrigin='anonymous';
      else img.removeAttribute('crossorigin');
      img.src=src;
    };
    if(sources.length>1||fail)img.addEventListener('error',()=>{
      if(++index<sources.length){load();return;}
      fail?.();
    });
    load();
  }
  function links(sources){
    return [...new Set((Array.isArray(sources)?sources:[]).map(validPhoto).filter(Boolean))].slice(0,limit);
  }
  async function attach(list){
    const valid=list.filter(p=>idPattern.test(p.id));
    if(!valid.length)return;
    const byId=new Map(valid.map(p=>[p.id,p]));
    const ids=[...byId.keys()];
    for(let i=0;i<ids.length;i+=100){
      try{
        const res=await supabaseClient.rpc('ap_product_galleries',{p_product_ids:ids.slice(i,i+100)});
        if(!res.error){
          for(const item of res.data||[]){
            const product=byId.get(item.product_id);
            if(product)product.gallery_urls=links(item.image_urls);
          }
        }
      }catch{/* Existing cover remains available if gallery metadata is unavailable. */}
    }
  }
  function setNote(message=''){if(note)note.textContent=message}
  function discard(){
    for(const item of entries)if(item.blob)URL.revokeObjectURL(item.blob);
    entries=[];
  }
  function paint(){
    if(!editor||!picker)return;
    picker.disabled=!ready||busy||entries.length>=limit;
    editor.replaceChildren();
    if(!entries.length)return;
    entries.forEach((item,index)=>{
      const tile=el('li','ap-gallery-preview-item');
      const image=el('img');
      image.src=item.blob||item.url;image.alt='Vista previa '+(index+1);
      image.addEventListener('error',()=>{image.replaceWith(el('span','ap-gallery-missing','Foto no disponible'))},{once:true});
      tile.append(image,el('span','ap-gallery-photo-label',index===0?'Foto principal':'Foto '+(index+1)));
      const actions=el('div','ap-gallery-editor-actions');
      if(index>0){
        const primary=btn('Hacer principal',()=>{
          if(busy)return;entries.unshift(entries.splice(index,1)[0]);paint();
        });
        primary.setAttribute('aria-label','Hacer principal la foto '+(index+1));
        const earlier=btn('Subir',()=>{
          if(busy)return;[entries[index-1],entries[index]]=[entries[index],entries[index-1]];paint();
        });
        earlier.setAttribute('aria-label','Mover foto '+(index+1)+' un lugar antes');
        actions.append(primary,earlier);
      }
      const remove=btn('Quitar',()=>{
        if(busy)return;const [old]=entries.splice(index,1);if(old.blob)URL.revokeObjectURL(old.blob);paint();
      });
      remove.setAttribute('aria-label','Quitar foto '+(index+1));actions.append(remove);
      for(const b of actions.querySelectorAll('button'))b.disabled=busy;
      tile.append(actions);editor.append(tile);
    });
  }
  function reset(){
    generation++;discard();ready=true;busy=false;if(picker)picker.value='';setNote();paint();
  }
  async function select(product){
    reset();
    const turn=generation;
    ready=false;setNote('Cargando las fotos guardadas…');paint();
    try{
      const r=await supabaseClient.rpc('ap_product_gallery',{p_product_id:product.id});
      if(turn!==generation)return;
      if(r.error||!Array.isArray(r.data))throw r.error||new Error('Galería no disponible');
      const source=r.data.length?r.data:(product.image_url?[product.image_url]:[]);
      const photos=links(source);
      if(photos.length!==source.length)throw new Error('La galería contiene una foto no válida.');
      entries=photos.map(url=>({url}));ready=true;setNote();
    }catch{
      if(turn===generation)setNote('No se pudieron cargar las fotos guardadas. Vuelve a abrir el producto antes de guardarlo.');
    }finally{if(turn===generation)paint()}
  }
  picker?.addEventListener('change',()=>{
    if(!ready||busy)return;
    const items=[...(picker.files||[])];
    picker.value='';
    if(!items.length)return;
    if(items.some(f=>!types.has(f.type)||!f.size||f.size>max)){
      setNote('Selecciona solo fotos JPG, PNG o WebP de hasta 5 MB cada una.');return;
    }
    const existing=new Set(entries.filter(x=>x.file).map(x=>x.key));
    const added=[];
    for(const f of items){
      const key=[f.name,f.size,f.lastModified,f.type].join('|');
      if(existing.has(key))continue;
      // Distinct files can share camera timestamps; this skip only prevents exact repeats.
      existing.add(key);added.push({file:f,key});
    }
    if(added.length+entries.length>limit){setNote('Puedes agregar hasta 8 fotos por producto.');return;}
    for(const item of added){item.blob=URL.createObjectURL(item.file);entries.push(item);}
    setNote(added.length?'':'Estas fotos ya están seleccionadas.');paint();
  });
  function lock(){
    if(!ready||busy)throw new Error('Espera a que la galería esté lista antes de guardar.');
    busy=true;paint();return generation;
  }
  function current(ticket){return ticket===generation}
  function release(ticket){if(current(ticket)){busy=false;paint()}}
  async function upload(ticket, uploader, progress){
    const urls=[];
    for(let i=0;i<entries.length;i++){
      if(!current(ticket))throw new Error('El producto abierto cambió. Vuelve a intentar.');
      const item=entries[i];
      if(!item.url){
        progress?.(i+1,entries.length);
        item.url=validPhoto(await uploader(item.file));
        if(!item.url)throw new Error('No se pudo guardar una foto.');
      }
      if(!current(ticket))throw new Error('El producto abierto cambió. Vuelve a intentar.');
      urls.push(item.url);
    }
    return urls;
  }
  function buildCarousel(product,{admin=false,priority=false}={}){
    if(!product)return null;
    const supplied=Array.isArray(product.gallery_urls)?product.gallery_urls:[];
    const photos=links(supplied.length?supplied:[product.image_url]);
    if(!photos.length)return null;
    const name=admin||typeof apCatalogDisplayName!=='function'?(product.name||'Producto'):apCatalogDisplayName(product);
    const wrapper=el('div','ap-gallery '+(admin?'ap-gallery-admin':'ap-gallery-customer'));
    const track=el('div','ap-gallery-track');
    track.setAttribute('aria-label','Fotos de '+name);
    if(photos.length>1){
      wrapper.setAttribute('role','region');
      wrapper.setAttribute('aria-roledescription','carrusel');
      wrapper.setAttribute('aria-label','Fotos de '+name);
      track.tabIndex=0;
    }
    wrapper.append(track);
    const frameButtons=[], dots=[], images=[];
    let index=0,pendingFrame=0,lastDrag=0,down;
    for(const [i,url] of photos.entries()){
      const frame=btn('',()=>{
        if(Date.now()-lastDrag<250)return;
        const items=photos.map(url=>({url,preview:preview(url)}));
        if(typeof abrirVisorFotosAPeople==='function')abrirVisorFotosAPeople(items,i,{title:name,product:true});
      },'ap-gallery-frame');
      frame.setAttribute('aria-label','Ampliar foto '+(i+1)+' de '+photos.length+': '+name);
      const img=el('img',admin?'product-photo':'');
      img.alt='';img.loading=i===0&&priority?'eager':'lazy';img.decoding='async';img.draggable=false;
      if(i===0&&priority)img.fetchPriority='high';
      const render=()=>loadPreview(img,url,()=>{img.replaceWith(el('span','ap-gallery-missing','Foto no disponible'))});
      if(i===0)render();
      images.push({img,render,url});
      frame.append(img);track.append(frame);frameButtons.push(frame);
    }
    if(photos.length===1)return wrapper;
    const previous=btn('‹',()=>go(index-1),'ap-gallery-arrow ap-gallery-prev');
    const next=btn('›',()=>go(index+1),'ap-gallery-arrow ap-gallery-next');
    previous.setAttribute('aria-label','Foto anterior');
    next.setAttribute('aria-label','Foto siguiente');
    const dotsBar=el('div','ap-gallery-dots');
    photos.forEach((_,i)=>{
      const dot=btn('',()=>go(i),'ap-gallery-dot');dot.setAttribute('aria-label','Mostrar foto '+(i+1));dots.push(dot);dotsBar.append(dot);
    });
    const page=el('span','ap-gallery-sr');page.setAttribute('aria-live','polite');
    const viewport=el('div','ap-gallery-viewport');track.replaceWith(viewport);
    viewport.append(track,previous,next);
    wrapper.append(dotsBar,page);
    function show(n){
      index=n;
      const photo=images[n];if(photo&&!photo.img.hasAttribute('src'))photo.render();
      previous.disabled=n===0;next.disabled=n===photos.length-1;
      for(const [i,dot] of dots.entries())dot.setAttribute('aria-current',i===n?'true':'false');
      for(const [i,frame] of frameButtons.entries())frame.tabIndex=i===n?0:-1;
      page.textContent='Foto '+(n+1)+' de '+photos.length;
    }
    function go(n){
      n=Math.max(0,Math.min(n,photos.length-1));
      track.scrollTo({left:track.clientWidth*n,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    }
    track.addEventListener('scroll',()=>{
      cancelAnimationFrame(pendingFrame);
      pendingFrame=requestAnimationFrame(()=>{
        if(track.clientWidth)show(Math.max(0,Math.min(photos.length-1,Math.round(track.scrollLeft/track.clientWidth))));
      });
    },{passive:true});
    track.addEventListener('keydown',event=>{
      if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();go(index+(event.key==='ArrowRight'?1:-1));}
    });
    track.addEventListener('pointerdown',event=>{down=[event.clientX,event.clientY]},{passive:true});
    track.addEventListener('pointerup',event=>{if(down&&Math.abs(event.clientX-down[0])>15)lastDrag=Date.now();down=null;},{passive:true});
    track.addEventListener('pointercancel',()=>{lastDrag=Date.now();down=null;},{passive:true});
    show(index);
    return wrapper;
  }
  const observeJobs=new WeakMap();
  const queue=new Map();
  let queued=false;
  function requestPhotos(product,update){
    if(Array.isArray(product.gallery_urls)){update();return;}
    const callbacks=queue.get(product)||[];
    callbacks.push(update);queue.set(product,callbacks);
    if(queued)return;
    queued=true;
    requestAnimationFrame(async()=>{
      queued=false;
      const jobs=[...queue];queue.clear();
      await attach(jobs.map(([p])=>p));
      for(const [,callbacks] of jobs)for(const cb of callbacks)cb();
    });
  }
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(records=>{
    for(const rec of records)if(rec.isIntersecting){
      observer.unobserve(rec.target);
      observeJobs.get(rec.target)?.();observeJobs.delete(rec.target);
    }
  },{rootMargin:'160px 0px'}):null;
  function carousel(product,options){
    const initial=buildCarousel(product,options);
    if(!initial||!idPattern.test(product.id)||Array.isArray(product.gallery_urls))return initial;
    const shell=el('div','ap-gallery-shell');
    shell.append(initial);
    const fetch=()=>requestPhotos(product,()=>{
      if(!shell.isConnected||!product.gallery_urls?.length||product.gallery_urls.length===1&&product.gallery_urls[0]===validPhoto(product.image_url))return;
      const next=buildCarousel(product,options);if(next)shell.replaceChildren(next);
    });
    if(observer){observeJobs.set(shell,fetch);observer.observe(shell);}
    else requestAnimationFrame(fetch);
    return shell;
  }
  window.apProductGallery={select,reset,lock,current,release,upload,carousel,preview,loadPreview};
})();
