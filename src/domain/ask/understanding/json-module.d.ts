/** ملف جمل الاختبار (JSON) يُستورد في اختبار الفهم مباشرة، بلا أنواع Node في الجذر. */
declare module "*.json" {
  const value: unknown;
  export default value;
}
