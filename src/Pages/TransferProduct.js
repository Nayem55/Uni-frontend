import { useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import dayjs from "dayjs";
import * as XLSX from "xlsx";
import { FaFileDownload, FaFileImport } from "react-icons/fa";

// Helper function to escape regex special characters
const escapeRegex = (string) => {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

// Function to get category and base name from product name
const getCategoryAndBase = (name) => {
  if (name.match(/^SD: /i)) return { cat: 'SD', base: name.replace(/^SD: /i, '') };
  if (name.match(/^Tester: /i)) return { cat: 'Tester', base: name.replace(/^Tester: /i, '') };
  return { cat: 'Fresh', base: name };
};

export default function TransferProduct({
  user,
  stock,
  getStockValue,
  allProducts,
}) {
  const [search, setSearch] = useState("");
  const [searchType, setSearchType] = useState("name");
  const [transferNo, setTransferNo] = useState("");
  const [fromCategory, setFromCategory] = useState("Fresh");
  const [toCategory, setToCategory] = useState("SD");
  const [searchResults, setSearchResults] = useState([]);
  const [cart, setCart] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedDate, setSelectedDate] = useState(
    dayjs().format("YYYY-MM-DD")
  );
  const [importFile, setImportFile] = useState(null);
  const [importLoading, setImportLoading] = useState(false);
  const [isTransferNoFromExcel, setIsTransferNoFromExcel] = useState(false);
  const isAdminPanel = !!allProducts;

  const categoryPrefixes = {
    Fresh: '',
    SD: 'SD: ',
    Tester: 'Tester: ',
  };

  const handleSearch = async (query) => {
    setSearch(query);
    if (query.length > 2) {
      setIsLoading(true);
      try {
        const fromPrefix = categoryPrefixes[fromCategory] || '';
        let searchValue = query;
        if (searchType === 'name') {
          searchValue = fromPrefix + query;
        }
        const escapedQuery = escapeRegex(searchValue);
        
        const response = await axios.get(
          "http://localhost:5000/search-product",
          { params: { search: query, type: searchType } }
        );

        // Filter to match fromCategory
        const fromProducts = response.data.filter((p) => {
          const { cat } = getCategoryAndBase(p.name);
          return cat === fromCategory;
        });
        setSearchResults(fromProducts);
      } catch (error) {
        console.error("Search error:", error);
        toast.error("Failed to search products");
      } finally {
        setIsLoading(false);
      }
    } else {
      setSearchResults([]);
    }
  };

  const addToCart = async (product, qty = 1) => {
    if (fromCategory === toCategory) {
      toast.error("From and To categories must be different");
      return;
    }

    const alreadyAdded = cart.find((item) => item.from.barcode === product.barcode);
    if (alreadyAdded) {
      toast.error("Already added to cart!");
      return;
    }

    try {
      // Validate product category
      const { cat, base } = getCategoryAndBase(product.name);
      if (cat !== fromCategory) {
        toast.error("Product does not match selected From category");
        return;
      }

      // Determine to prefix and name
      const toPrefix = categoryPrefixes[toCategory] || '';
      const toName = toPrefix + base;
      const escapedToName = escapeRegex(toName);
      
      const toResponse = await axios.get(
        "http://localhost:5000/search-product",
        { params: { search: escapedToName, type: "name" } }
      );
      const toProduct = toResponse.data[0];
      if (!toProduct) {
        toast.error(`${toCategory} version not found for ${base}`);
        return;
      }

      const encodedOutlet = encodeURIComponent(user.outlet);
      // Fetch from stock
      const fromStockRes = await axios.get(
        `http://localhost:5000/outlet-stock?barcode=${product.barcode}&outlet=${encodedOutlet}`
      );
      const fromStock = fromStockRes.data?.stock?.currentStock ?? 0;

      if (fromStock < qty) {
        toast.error(`Insufficient stock for ${product.name}. Available: ${fromStock}`);
        return;
      }

      // Fetch to stock (for display/reference)
      const toStockRes = await axios.get(
        `http://localhost:5000/outlet-stock?barcode=${toProduct.barcode}&outlet=${encodedOutlet}`
      );
      const toStock = toStockRes.data?.stock?.currentStock ?? 0;

      setCart((prev) => [
        ...prev,
        {
          from: product,
          to: toProduct,
          fromStock,
          toStock,
          quantity: qty,
        },
      ]);
      setSearch("");
    } catch (err) {
      console.error("Add to cart error:", err);
      toast.error("Failed to add product. Please try again.");
    }
  };

  const updateQuantity = (barcode, value) => {
    const newValue = parseInt(value) || 0;
    setCart((prev) =>
      prev.map((item) =>
        item.from.barcode === barcode
          ? {
              ...item,
              quantity: Math.min(newValue, item.fromStock),
            }
          : item
      )
    );
  };

  const removeFromCart = (barcode) => {
    setCart((prev) => prev.filter((item) => item.from.barcode !== barcode));
  };

  // Excel Import Functions
  const handleFileUpload = (e) => {
    const uploadedFile = e.target.files[0];
    if (!uploadedFile) return;
    setImportFile(uploadedFile);
  };

  const readExcelFile = (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: "array", cellDates: true });
          const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
          const jsonData = XLSX.utils.sheet_to_json(firstSheet);
          resolve(jsonData);
        } catch (error) {
          reject(error);
        }
      };
      reader.onerror = (error) => reject(error);
      reader.readAsArrayBuffer(file);
    });
  };

  const processExcelData = async (data) => {
    setImportLoading(true);
    let successCount = 0;
    let errorCount = 0;

    try {
      // Check for transfer number in the first row
      const transferNoFromExcel = data[0]["Transfer No"]?.toString().trim();
      if (transferNoFromExcel) {
        setTransferNo(transferNoFromExcel);
        setIsTransferNoFromExcel(true);
      }

      const fromPrefix = categoryPrefixes[fromCategory] || '';

      for (const row of data) {
        try {
          // Skip empty rows or instruction rows
          if (!row["Product Name"]) continue;

          // Skip rows with quantity 0
          const quantity = parseInt(row["Quantity"] || 0);
          if (quantity <= 0) continue;

          let product;
          const baseName = row["Product Name"];
          const searchName = fromPrefix + baseName;
          const escapedSearchName = escapeRegex(searchName);

          if (isAdminPanel) {
            // Find product in allProducts for admin panel
            product = allProducts.find(
              (p) =>
                p.name === searchName && p.barcode
            );
          } else {
            // API call for non-admin
            const productResponse = await axios.get(
              "http://localhost:5000/search-product",
              {
                params: {
                  search: escapedSearchName,
                  type: "name",
                },
              }
            );
            product = productResponse.data[0];
          }

          if (!product) {
            errorCount++;
            continue;
          }

          // Use addToCart logic with quantity
          await addToCart(product, quantity);
          successCount++;
        } catch (error) {
          console.error(`Error processing row:`, error);
          errorCount++;
        }
      }

      if (successCount > 0) {
        toast.success(`Imported ${successCount} products successfully`);
      }
      if (errorCount > 0) {
        toast.error(`Failed to import ${errorCount} products`);
      }
    } catch (error) {
      console.error("Error processing file:", error);
      toast.error("Failed to process the file");
    } finally {
      setImportLoading(false);
      setImportFile(null);
      document.getElementById("import-file").value = "";
    }
  };

  const handleBulkImport = async () => {
    if (!importFile) {
      toast.error("Please select a file first");
      return;
    }
    try {
      const data = await readExcelFile(importFile);
      await processExcelData(data);
    } catch (error) {
      console.error("Import error:", error);
      toast.error("Failed to import file");
    }
  };

  const downloadDemoFile = async () => {
    try {
      let productsToExport = [];

      if (isAdminPanel) {
        // Validate allProducts
        if (!Array.isArray(allProducts) || allProducts.length === 0) {
          console.error("allProducts is not a valid array or is empty");
          toast.error("No products available to generate template");
          return;
        }

        const categoryProducts = allProducts.filter((p) => {
          if (!p || typeof p !== "object" || !p.name) {
            console.warn("Invalid product entry:", p);
            return false;
          }
          const { cat } = getCategoryAndBase(p.name);
          return cat === fromCategory;
        });

        productsToExport = [
          { "Transfer No": "" }, // Instruction row for transfer number
          ...categoryProducts.map((product) => ({
            "Transfer No": "",
            "Product Name": getCategoryAndBase(product.name).base,
            Quantity: "0",
          })),
        ];

        if (productsToExport.length === 1) { // Only instruction row
          console.error("No valid products found after filtering");
          toast.error(`No ${fromCategory} products available to generate template`);
          return;
        }
      } else {
        // Fallback to sample data in non-admin mode
        productsToExport = [
          { "Transfer No": "" },
          {
            "Transfer No": "",
            "Product Name": "Sample Product",
            Quantity: "0",
          },
          {
            "Transfer No": "",
            "Product Name": "Another Product",
            Quantity: "0",
          },
        ];
      }

      // Create worksheet
      const worksheet = XLSX.utils.json_to_sheet(productsToExport);
      
      // Set column widths
      const wscols = [
        { wch: 20 }, // Transfer No
        { wch: 40 }, // Product Name
        { wch: 18 }, // Quantity
      ];
      worksheet["!cols"] = wscols;

      // Create workbook and append sheet
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Transfer_product");

      // Write file
      XLSX.writeFile(workbook, "Transfer_product.xlsx");
    } catch (error) {
      console.error("Error generating template:", error.message, error.stack);
      toast.error("Failed to generate template: " + error.message);
    }
  };

  const handleSubmit = async () => {
    if (cart.length === 0) return;
    if (!transferNo) {
      toast.error("Please provide Transfer no.");
      return;
    }
    setIsSubmitting(true);

    try {
      const requestData = {
        type: "transfer",
        transferNo,
        outlet: user.outlet,
        asm: user.asm,
        rsm: user.rsm,
        zone: user.zone,
        user: user.name,
        userID: user._id,
        date: dayjs(selectedDate).format("YYYY-MM-DD HH:mm:ss"),
        fromCategory,
        toCategory,
        items: cart.map((item) => ({
          from_barcode: item.from.barcode,
          to_barcode: item.to.barcode,
          quantity: item.quantity,
          currentFromStock: item.fromStock,
          currentToStock: item.toStock,
        })),
      };

      const response = await axios.post(
        "http://localhost:5000/primary-request",
        requestData
      );

      if (response.data.success) {
        toast.success("Transfer request submitted for verification!");
        getStockValue(user.outlet);
        setCart([]);
        setSearch("");
        setSearchResults([]);
        setTransferNo("");
        setIsTransferNoFromExcel(false);
      } else {
        throw new Error("Submission failed");
      }
    } catch (err) {
      console.error("Submission error:", err);
      toast.error("Failed to submit request.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-4 w-full max-w-md mx-auto bg-gray-100 min-h-screen">
      {/* Date & Transfer No */}
      <div className="flex gap-4 bg-white p-4 shadow rounded-lg mb-4 items-center">
        <input
          type="date"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="text-sm font-semibold border rounded p-1"
          max={dayjs().format("YYYY-MM-DD")}
        />
        <input
          type="text"
          value={transferNo}
          onChange={(e) => {
            setTransferNo(e.target.value);
            setIsTransferNoFromExcel(false);
          }}
          className="text-sm font-semibold border rounded p-1 w-[160px]"
          placeholder="Transfer No."
          disabled={isTransferNoFromExcel}
          title={isTransferNoFromExcel ? "Transfer No. set from Excel file" : ""}
        />
      </div>

      {/* Transfer From Category */}
      <div className="bg-white p-4 shadow rounded-lg mb-4">
        <label className="text-sm font-semibold mb-2 block">Transfer From:</label>
        <select
          value={fromCategory}
          onChange={(e) => setFromCategory(e.target.value)}
          className="w-full p-2 border rounded-lg"
        >
          <option value="Fresh">Fresh</option>
          <option value="SD">SD</option>
          <option value="Tester">Tester</option>
        </select>
      </div>

      {/* Transfer To Category */}
      <div className="bg-white p-4 shadow rounded-lg mb-4">
        <label className="text-sm font-semibold mb-2 block">Transfer To:</label>
        <select
          value={toCategory}
          onChange={(e) => setToCategory(e.target.value)}
          className="w-full p-2 border rounded-lg"
        >
          <option value="Fresh">Fresh</option>
          <option value="SD">SD</option>
          <option value="Tester">Tester</option>
        </select>
      </div>

      {/* Import/Export Controls */}
      <div className="flex gap-4 my-4">
        <button
          onClick={downloadDemoFile}
          className="bg-blue-600 hover:bg-blue-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 text-sm"
        >
          <FaFileDownload /> Template
        </button>
        <input
          id="import-file"
          type="file"
          accept=".xlsx, .xls, .csv"
          onChange={handleFileUpload}
          className="hidden"
        />
        <label
          htmlFor="import-file"
          className="bg-green-600 hover:bg-green-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 cursor-pointer text-sm w-full"
        >
          <FaFileImport /> Import
        </label>
        <button
          onClick={handleBulkImport}
          disabled={importLoading || !importFile}
          className="bg-purple-600 hover:bg-purple-700 w-[200px] font-bold text-white px-3 py-2 rounded flex items-center gap-1 text-sm disabled:bg-gray-400"
        >
          {importLoading ? "Processing..." : "Add To Cart"}
        </button>
      </div>

      {/* Search Box */}
      <div className="relative mb-4">
        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            handleSearch(e.target.value);
          }}
          placeholder={`Search ${fromCategory.toLowerCase()} product...`}
          className="w-full p-2 border rounded-lg"
        />
        <select
          value={searchType}
          onChange={(e) => setSearchType(e.target.value)}
          className="absolute right-[0px] top-[0px] p-[7px] mt-[1px] mr-[1px] bg-white border rounded-lg"
        >
          <option value="name">By Name</option>
          <option value="barcode">By Barcode</option>
        </select>
        {search && (
          <ul className="absolute bg-white w-full border rounded-lg mt-1 shadow z-10">
            {isLoading ? (
              <li className="p-2">Loading...</li>
            ) : (
              searchResults.map((p) => (
                <li
                  key={p._id}
                  onClick={() => addToCart(p)}
                  className="p-2 cursor-pointer hover:bg-gray-200"
                >
                  {p.name}
                </li>
              ))
            )}
          </ul>
        )}
      </div>

      {/* Transfer Table */}
      <div className="bg-white p-4 shadow rounded-lg mb-4">
        <div className="overflow-x-hidden w-full">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b bg-gray-200 text-xs">
                <th className="p-2 w-[60px] text-left">Product</th>
                <th className="p-2 w-[60px] text-center">{fromCategory} Stock</th>
                <th className="p-2 w-[60px] text-center">Quantity</th>
                <th className="p-2 w-[40px] text-center"></th>
              </tr>
            </thead>
            <tbody>
              {cart.map((item) => (
                <tr key={item.from.barcode} className="border-b text-xs">
                  <td className="p-2 text-left break-words max-w-[120px] whitespace-normal">
                    {item.from.name} → {item.to.name}
                  </td>
                  <td className="p-2 text-center">{item.fromStock}</td>
                  <td className="p-1 text-center">
                    <input
                      type="number"
                      value={item.quantity}
                      onChange={(e) =>
                        updateQuantity(item.from.barcode, e.target.value)
                      }
                      className="border rounded px-1 py-0.5 text-center text-xs w-full max-w-[50px]"
                      min="1"
                      max={item.fromStock}
                    />
                  </td>
                  <td className="text-center">
                    <button onClick={() => removeFromCart(item.from.barcode)}>
                      <svg
                        className="w-4 h-4 mx-auto"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 448 512"
                      >
                        <path
                          fill="#FD0032"
                          d="M135.2 17.7L128 32 32 32C14.3 32 0 46.3 0 64S14.3 96 32 96l384 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-96 0-7.2-14.3C307.4 6.8 296.3 0 284.2 0L163.8 0c-12.1 0-23.2 6.8-28.6 17.7zM416 128L32 128 53.2 467c1.6 25.3 22.6 45 47.9 45l245.8 0c25.3 0 46.3-19.7 47.9-45L416 128z"
                        />
                      </svg>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Overall Total & Submit Button */}
      <div className="flex justify-between items-center bg-white p-4 shadow rounded-lg">
        <span className="text-lg font-bold">
          Total: {cart.reduce((sum, item) => sum + item.quantity, 0)} PCS
        </span>
        <button
          onClick={handleSubmit}
          disabled={isSubmitting}
          className="bg-gray-900 text-white px-4 py-2 rounded-lg flex items-center justify-center w-[140px] h-[40px]"
        >
          {isSubmitting ? (
            <svg
              className="animate-spin h-5 w-5 text-white"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              ></circle>
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
              ></path>
            </svg>
          ) : (
            "Submit"
          )}
        </button>
      </div>
    </div>
  );
}