import { useState, useEffect, useMemo } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import dayjs from "dayjs";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  FiSearch,
  FiCalendar,
  FiEye,
  FiX,
  FiEdit2,
  FiTrash2,
  FiCheck,
  FiXCircle,
  FiDownload,
  FiChevronDown,
} from "react-icons/fi";
import { useNavigate } from "react-router-dom";

export default function PrimaryRequest() {
  const user = JSON.parse(localStorage.getItem("wms-user"));
  const [searchInvoice, setSearchInvoice] = useState("");
  const [requests, setRequests] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editableItems, setEditableItems] = useState([]);
  const [editableDate, setEditableDate] = useState("");
  const [filters, setFilters] = useState({
    status: "pending",
    type: "all",
    warehouse: user?.outlet || "GVI Warehouse",
    startDate: dayjs().startOf("month").format("YYYY-MM-DD"),
    endDate: dayjs().endOf("month").format("YYYY-MM-DD"),
  });
  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState("");
  const [confirmCallback, setConfirmCallback] = useState(() => {});
  const [isConfirmLoading, setIsConfirmLoading] = useState(false);
  const [exportDropdownOpen, setExportDropdownOpen] = useState(false);
  const [pageExportDropdownOpen, setPageExportDropdownOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!user) {
      navigate("/login");
    } else if (user.outlet) {
      setFilters((prev) => ({ ...prev, warehouse: user.outlet }));
    }
  }, []);

  const getDisplayType = (type) => {
    const typeMap = {
      opening: "Opening",
      primary: "Stock In",
      secondary: "Sales",
      "market return": "Transfer from",
      "office return": "Transfer to",
      transfer: "Transfer",
    };
    return typeMap[type] || type;
  };

  const handleSearchInvoice = (query) => {
    setSearchInvoice(query);
    setFilters((prev) => ({ ...prev, invoiceNo: query }));
  };

  const fetchRequests = async () => {
    setIsLoading(true);
    try {
      const params = {};
      if (filters.status !== "all") params.status = filters.status;
      if (filters.type !== "all") params.type = filters.type;
      if (filters.warehouse !== "all") params.outlet = filters.warehouse;
      if (filters.startDate) params.startDate = filters.startDate;
      if (filters.endDate) params.endDate = filters.endDate;
      if (filters.invoiceNo) params.invoiceNo = filters.invoiceNo;

      const res = await axios.get("http://localhost:5000/order-requests", {
        params,
        headers: { "wms-user": JSON.stringify(user) },
      });

      const data = res.data.data || [];
      const statusOrder = {
        pending: 0,
        change: 1,
        rejected: 2,
        confirmed: 3,
      };
      const sorted = [...data].sort((a, b) => {
        const statusDiff = statusOrder[a.status] - statusOrder[b.status];
        if (statusDiff !== 0) return statusDiff;
        return new Date(b.createdAt) - new Date(a.createdAt);
      });
      setRequests(sorted);
    } catch (err) {
      console.error("[fetchRequests]", err);
      toast.error("Failed to fetch requests");
    } finally {
      setIsLoading(false);
    }
  };

  const handleStatusUpdate = async (id, status) => {
    setIsConfirmLoading(true);
    try {
      await axios.put(
        `http://localhost:5000/order-requests/${id}`,
        { status },
        { headers: { "wms-user": JSON.stringify(user) } }
      );
      toast.success(`Request ${status}`);
      fetchRequests();
    } catch (err) {
      console.error("[handleStatusUpdate]", err);
      toast.error(err.response?.data?.message || "Failed to update status");
    } finally {
      setIsConfirmLoading(false);
      setShowConfirm(false);
    }
  };

  const onStatusUpdate = (id, status) => {
    setConfirmMessage(`Are you sure you want to ${status} this request?`);
    setConfirmCallback(() => () => handleStatusUpdate(id, status));
    setShowConfirm(true);
  };

  const openViewModal = (request) => {
    setSelectedRequest(request);
    setEditableDate(dayjs(request.date).format("YYYY-MM-DD"));
    setIsEditing(false);
  };

  const openEditModal = (request) => {
    setSelectedRequest(request);
    setEditableItems(
      request.items.map((item) => ({
        ...item,
        quantity: item.qty || item.quantity || item.newStock || 0,
      }))
    );
    setEditableDate(dayjs(request.date).format("YYYY-MM-DD"));
    setIsEditing(true);
  };

  const closeModal = () => {
    setSelectedRequest(null);
    setIsEditing(false);
    setEditableItems([]);
    setEditableDate("");
    setExportDropdownOpen(false);
    setPageExportDropdownOpen(false);
  };

  const updateEditableItem = (index, quantity) => {
    setEditableItems((prev) =>
      prev.map((item, i) =>
        i === index ? { ...item, quantity: parseInt(quantity) || 0 } : item
      )
    );
  };

  const removeEditableItem = (index) => {
    setEditableItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSaveEdit = async () => {
    if (editableItems.length === 0)
      return toast.error("No products in request");
    if (editableItems.some((item) => item.quantity < 0))
      return toast.error("All quantities must be greater than 0");
    if (!editableDate) return toast.error("Please select a valid date");

    let updatedItems;
    if (selectedRequest.type === "transfer") {
      updatedItems = editableItems.map((item) => ({
        from_barcode: item.from_barcode,
        to_barcode: item.to_barcode,
        quantity: item.quantity,
      }));
    } else {
      updatedItems = editableItems.map((item) => ({
        barcode: item.barcode,
        name: item.name || "Unknown Product",
        qty: item.quantity,
      }));
    }

    try {
      await axios.put(
        `http://localhost:5000/order-requests/${selectedRequest._id}/items`,
        { items: updatedItems, date: editableDate },
        { headers: { "wms-user": JSON.stringify(user) } }
      );
      toast.success("Request updated successfully!");
      fetchRequests();
      closeModal();
    } catch (err) {
      console.error("[handleSaveEdit]", err);
      toast.error(err.response?.data?.message || "Failed to update request");
    }
  };

  const handleDelete = async (id) => {
    setIsConfirmLoading(true);
    try {
      await axios.delete(`http://localhost:5000/order-requests/${id}`, {
        headers: { "wms-user": JSON.stringify(user) },
      });
      toast.success("Request deleted successfully!");
      fetchRequests();
    } catch (err) {
      console.error("[handleDelete]", err);
      toast.error(err.response?.data?.message || "Failed to delete request");
    } finally {
      setIsConfirmLoading(false);
      setShowConfirm(false);
    }
  };

  const onDelete = (id) => {
    setConfirmMessage("Are you sure you want to delete this request?");
    setConfirmCallback(() => () => handleDelete(id));
    setShowConfirm(true);
  };

  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const exportToExcel = (request) => {
    const rows = request.items.map((it) => ({
      "Invoice No": request.invoiceNo || request.transferNo || request._id,
      Date: dayjs(request.date).format("YYYY-MM-DD"),
      Status: request.status,
      Type: getDisplayType(request.type),
      Outlet: request.outlet,
      "Requested By": request.name || request.user,
      Barcode: it.barcode,
      Product: it.name,
      Quantity: it.qty || it.quantity || it.newStock || 0,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, "OrderRequest");
    XLSX.writeFile(
      wb,
      `Order_Request_${request.invoiceNo || request.transferNo || request._id}.xlsx`
    );
    setExportDropdownOpen(false);
  };

  const exportPageToExcel = () => {
    const rows = requests.flatMap((request) =>
      request.items.map((it) => ({
        "Invoice No": request.invoiceNo || request.transferNo || request._id,
        Date: dayjs(request.date).format("YYYY-MM-DD"),
        Status: request.status,
        Type: getDisplayType(request.type),
        Outlet: request.outlet,
        "Requested By": request.name || request.user,
        Barcode: it.barcode,
        Product: it.name,
        Quantity: it.qty || it.quantity || it.newStock || 0,
      }))
    );
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, "OrderRequests");
    XLSX.writeFile(wb, `All_Order_Requests_${dayjs().format("YYYY-MM-DD")}.xlsx`);
    setPageExportDropdownOpen(false);
  };

  const exportToPDF = (request) => {
    const doc = new jsPDF();
    
    doc.setFontSize(16);
    doc.text(
      `Order Request - ${request.invoiceNo || request.transferNo || request._id}`,
      14,
      15
    );
    
    const totalQty = request.items.reduce(
      (sum, item) => sum + (item.qty || item.quantity || item.newStock || 0),
      0
    );
    doc.setFontSize(10);
    doc.text(`Total Quantity: ${totalQty}`, 14, 25);
    
    const tableData = request.items.map((it) => [
      request.invoiceNo || request.transferNo || request._id,
      dayjs(request.date).format("DD MMM YYYY"),
      request.status,
      getDisplayType(request.type),
      request.outlet,
      it.barcode,
      it.name,
      (it.qty || it.quantity || it.newStock || 0).toString(),
    ]);
    
    autoTable(doc, {
      startY: 35,
      head: [['Invoice No', 'Date', 'Status', 'Type', 'Outlet', 'Barcode', 'Product', 'Qty']],
      body: tableData,
      theme: 'grid',
      headStyles: { fillColor: [79, 70, 229] },
      margin: { top: 35 },
    });
    
    doc.save(
      `Order_Request_${request.invoiceNo || request.transferNo || request._id}.pdf`
    );
    setExportDropdownOpen(false);
  };

  const exportPageToPDF = () => {
    const doc = new jsPDF();
    
    doc.setFontSize(16);
    doc.text(`All Order Requests - ${dayjs().format("YYYY-MM-DD")}`, 14, 15);
    
    const totalQty = requests.reduce(
      (sum, request) =>
        sum +
        request.items.reduce(
          (itemSum, item) =>
            itemSum + (item.qty || item.quantity || item.newStock || 0),
          0
        ),
      0
    );
    doc.setFontSize(10);
    doc.text(`Total Quantity: ${totalQty}`, 14, 25);
    
    const tableData = requests.flatMap((request) =>
      request.items.map((it) => [
        request.invoiceNo || request.transferNo || request._id,
        dayjs(request.date).format("DD MMM YYYY"),
        request.status,
        getDisplayType(request.type),
        request.outlet,
        it.barcode,
        it.name,
        (it.qty || it.quantity || it.newStock || 0).toString(),
      ])
    );
    
    autoTable(doc, {
      startY: 35,
      head: [['Invoice No', 'Date', 'Status', 'Type', 'Outlet', 'Barcode', 'Product', 'Qty']],
      body: tableData,
      theme: 'grid',
      headStyles: { fillColor: [79, 70, 229] },
      margin: { top: 35 },
    });
    
    doc.save(`All_Order_Requests_${dayjs().format("YYYY-MM-DD")}.pdf`);
    setPageExportDropdownOpen(false);
  };

  useEffect(() => {
    if (user) {
      fetchRequests();
    }
  }, [filters]);

  // Compute total quantity dynamically based on isEditing
  const totalQuantity = useMemo(() => {
    return isEditing
      ? editableItems.reduce((sum, item) => sum + (item.quantity || 0), 0)
      : selectedRequest?.items.reduce(
          (sum, item) => sum + (item.qty || item.quantity || item.newStock || 0),
          0
        ) || 0;
  }, [isEditing, editableItems, selectedRequest]);

  return (
    <div className="p-6 w-full max-w-5xl mx-auto bg-gray-50 min-h-screen mt-4">
      <div className="flex justify-between items-center bg-white p-6 shadow-md rounded-xl mb-6">
        <h1 className="text-2xl font-semibold text-gray-800">Order Requests</h1>
        {user?.role === "ADMIN" && (
          <div className="relative">
            <button
              onClick={() => setPageExportDropdownOpen(!pageExportDropdownOpen)}
              className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg shadow-sm transition-colors"
            >
              <FiDownload className="text-lg" />
              <span>Export All</span>
              <FiChevronDown />
            </button>
            {pageExportDropdownOpen && (
              <div className="absolute right-0 mt-2 w-48 bg-white rounded-md shadow-lg py-1 z-10">
                <button
                  onClick={exportPageToExcel}
                  className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                >
                  Export to Excel
                </button>
                <button
                  onClick={exportPageToPDF}
                  className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                >
                  Export to PDF
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="bg-white p-6 shadow-md rounded-xl mb-6">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Search by Invoice No
            </label>
            <div className="relative">
              <FiSearch className="absolute left-4 top-3.5 text-gray-500 text-lg" />
              <input
                type="text"
                value={searchInvoice}
                onChange={(e) => handleSearchInvoice(e.target.value)}
                placeholder="Enter invoice"
                className="w-full pl-12 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Start Date
            </label>
            <input
              type="date"
              value={filters.startDate}
              onChange={(e) => handleFilterChange("startDate", e.target.value)}
              className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 transition"
              max={dayjs().format("YYYY-MM-DD")}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              End Date
            </label>
            <input
              type="date"
              value={filters.endDate}
              onChange={(e) => handleFilterChange("endDate", e.target.value)}
              className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 transition"
              max={dayjs().format("YYYY-MM-DD")}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Type
            </label>
            <select
              value={filters.type}
              onChange={(e) => handleFilterChange("type", e.target.value)}
              className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 transition"
            >
              <option value="all">All</option>
              <option value="opening">Opening</option>
              <option value="primary">Stock In</option>
              <option value="secondary">Sales</option>
              <option value="office return">Stock Transfer</option>
              <option value="transfer">Product Transfer</option>
              <option value="return">Return</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Status
            </label>
            <select
              value={filters.status}
              onChange={(e) => handleFilterChange("status", e.target.value)}
              className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 transition"
            >
              <option value="all">All</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="change">Change</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
          {!user?.outlet && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Warehouse
              </label>
              <select
                value={filters.warehouse}
                onChange={(e) =>
                  handleFilterChange("warehouse", e.target.value)
                }
                className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500 transition"
              >
                <option value="all">All</option>
                <option value="AMD Warehouse">AMD Warehouse</option>
                <option value="GVI Warehouse">GVI Warehouse</option>
                <option value="RL Warehouse">RL Warehouse</option>
              </select>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white p-6 shadow-md rounded-xl mb-6">
        {isLoading ? (
          <div className="text-center p-6 text-gray-600">
            Loading requests...
          </div>
        ) : requests.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-gray-50 text-gray-700">
                  <th className="p-3 text-left">Invoice No.</th>
                  <th className="p-3 text-left">Date</th>
                  <th className="p-3 text-center">Total Quantity</th>
                  <th className="p-3 text-left">Type</th>
                  <th className="p-3 text-left">Status</th>
                  <th className="p-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((request) => {
                  const totalQty = request.items.reduce(
                    (sum, item) =>
                      sum + (item.qty || item.quantity || item.newStock || 0),
                    0
                  );
                  return (
                    <tr
                      key={request._id}
                      className="border-b hover:bg-gray-50 transition"
                    >
                      <td className="p-3">
                        <button
                          onClick={() => openViewModal(request)}
                          className="text-blue-600 hover:text-blue-800 font-medium transition"
                        >
                          {request.invoiceNo ||
                            request.transferNo ||
                            request._id}
                        </button>
                      </td>
                      <td className="p-3 text-gray-800">
                        {dayjs(request.date).format("YYYY-MM-DD")}
                      </td>
                      <td className="p-3 text-center text-gray-800">
                        {totalQty}
                      </td>
                      <td className="p-3 capitalize text-gray-800">
                        {getDisplayType(request.type)}{" "}
                        {request.type === "transfer"
                          ? `( ${request.fromCategory} => ${request.toCategory} )`
                          : request.transferToOutlet}
                      </td>
                      <td className="p-3 capitalize text-gray-800">
                        {request.status}
                      </td>
                      <td className="p-3 text-center">
                        <div className="flex justify-center gap-3">
                          {user?.role === "ADMIN" && request.status !== "confirmed" && (
                            <button
                              onClick={() => openEditModal(request)}
                              title="Edit"
                              className="text-yellow-600 hover:text-yellow-800 transition"
                            >
                              <FiEdit2 className="text-lg" />
                            </button>
                          )}
                          {request.status !== "confirmed" && (
                            <button
                              onClick={() =>
                                onStatusUpdate(request._id, "confirmed")
                              }
                              title="Confirm"
                              className="bg-green-600 text-white px-2 py-1 rounded text-xs hover:bg-green-700 transition"
                            >
                              Confirm
                            </button>
                          )}
                          {request.status !== "confirmed" && (
                            <button
                              onClick={() =>
                                onStatusUpdate(request._id, "change")
                              }
                              title="Change"
                              className="bg-orange-600 text-white px-2 py-1 rounded text-xs hover:bg-orange-700 transition"
                            >
                              Change
                            </button>
                          )}
                          {request.status !== "confirmed" && (
                            <button
                              onClick={() =>
                                onStatusUpdate(request._id, "rejected")
                              }
                              title="Reject"
                              className="bg-red-600 text-white px-2 py-1 rounded text-xs hover:bg-red-700 transition"
                            >
                              Reject
                            </button>
                          )}
                          {(user?.role === "ADMIN" && request.status !== "confirmed") && (
                            <button
                              onClick={() => onDelete(request._id)}
                              title="Delete"
                              className="text-gray-600 hover:text-gray-800 transition"
                            >
                              <FiTrash2 className="text-lg" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-center p-10">
            <h3 className="text-xl font-medium text-gray-900">
              No requests found
            </h3>
            <p className="mt-2 text-sm text-gray-500">
              Try adjusting the filters or invoice search
            </p>
          </div>
        )}
      </div>

      {selectedRequest && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white p-8 rounded-xl max-w-3xl w-full max-h-[80vh] overflow-y-auto shadow-2xl">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-semibold text-gray-800">
                Invoice No :{" "}
                {selectedRequest.invoiceNo ||
                  selectedRequest.transferNo ||
                  selectedRequest._id}
              </h2>
              <div className="flex items-center gap-4">
                <div className="bg-indigo-100 text-indigo-800 px-4 py-2 rounded-lg">
                  <span className="font-semibold">
                    Total Qty: {totalQuantity}
                  </span>
                </div>
                {user?.role === "ADMIN" && (
                  <div className="relative">
                    <button
                      onClick={() => setExportDropdownOpen(!exportDropdownOpen)}
                      className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg shadow-sm transition-colors"
                    >
                      <FiDownload className="text-lg" />
                      <span>Export</span>
                      <FiChevronDown />
                    </button>
                    {exportDropdownOpen && (
                      <div className="absolute right-0 mt-2 w-48 bg-white rounded-md shadow-lg py-1 z-10">
                        <button
                          onClick={() => exportToExcel(selectedRequest)}
                          className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                        >
                          Export to Excel
                        </button>
                        <button
                          onClick={() => exportToPDF(selectedRequest)}
                          className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                        >
                          Export to PDF
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <button
                  onClick={closeModal}
                  className="text-gray-600 hover:text-gray-800 transition"
                >
                  <FiX className="text-xl" />
                </button>
              </div>
            </div>
            <div className="mb-6 grid grid-cols-2 gap-4 text-sm text-gray-700">
              <p>
                <strong className="text-gray-900">Outlet:</strong>{" "}
                {selectedRequest.outlet}
              </p>
              <p>
                <strong className="text-gray-900">User:</strong>{" "}
                {selectedRequest.name || selectedRequest.user}
              </p>
              <p>
                <strong className="text-gray-900">Date:</strong>{" "}
                {isEditing ? (
                  <input
                    type="date"
                    value={editableDate}
                    onChange={(e) => setEditableDate(e.target.value)}
                    className="border border-gray-300 rounded px-2 py-1 focus:ring-2 focus:ring-blue-500"
                    max={dayjs().format("YYYY-MM-DD")}
                  />
                ) : (
                  dayjs(selectedRequest.date).format("YYYY-MM-DD HH:mm")
                )}
              </p>
              <p>
                <strong className="text-gray-900">Type:</strong>{" "}
                {getDisplayType(selectedRequest.type)}
                {selectedRequest.type === "transfer"
                  ? ` ${selectedRequest.toCategory}`
                  : ""}
              </p>
              <p>
                <strong className="text-gray-900">Status:</strong>{" "}
                {selectedRequest.status}
              </p>
              <p>
                <strong className="text-gray-900">Party Name:</strong>{" "}
                {selectedRequest.partyName}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-gray-50 text-gray-700">
                    <th className="p-3 text-left">Product</th>
                    <th className="p-3 text-center">Quantity</th>
                    {isEditing && <th className="p-3 text-center">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {(isEditing ? editableItems : selectedRequest.items).map(
                    (item, index) => (
                      <tr
                        key={index}
                        className="border-b hover:bg-gray-50 transition"
                      >
                        <td className="p-3 text-gray-800">
                          {selectedRequest.type === "transfer"
                            ? `${
                                item.from_name || item.from_barcode || "Unknown"
                              } → ${
                                item.to_name || item.to_barcode || "Unknown"
                              }`
                            : item.name || "Unknown Product"}
                        </td>
                        <td className="p-3 text-center text-gray-800">
                          {isEditing ? (
                            <input
                              type="number"
                              min="1"
                              value={item.quantity}
                              onChange={(e) =>
                                updateEditableItem(index, e.target.value)
                              }
                              className="w-20 border border-gray-300 rounded px-2 py-1 text-center focus:ring-2 focus:ring-blue-500"
                            />
                          ) : (
                            item.qty || item.quantity || item.newStock || 0
                          )}
                        </td>
                        {isEditing && (
                          <td className="p-3 text-center">
                            <button
                              onClick={() => removeEditableItem(index)}
                              className="text-red-600 hover:text-red-800 transition"
                            >
                              <FiTrash2 className="text-lg" />
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
            {isEditing && (
              <div className="mt-6 flex justify-end gap-3">
                <button
                  onClick={handleSaveEdit}
                  className="bg-blue-600 text-white px-6 py-2 rounded-xl hover:bg-blue-700 transition font-medium"
                >
                  Save Changes
                </button>
                <button
                  onClick={closeModal}
                  className="bg-gray-200 text-gray-800 px-6 py-2 rounded-xl hover:bg-gray-300 transition font-medium"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {showConfirm && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white p-8 rounded-xl shadow-2xl max-w-md w-full">
            <h3 className="text-xl font-semibold text-gray-800 mb-4">
              Confirm Action
            </h3>
            <p className="text-gray-600 mb-6">{confirmMessage}</p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => {
                  confirmCallback();
                }}
                disabled={isConfirmLoading}
                className={`bg-blue-600 text-white px-6 py-2 rounded-xl font-medium flex items-center gap-2
                  ${
                    isConfirmLoading
                      ? "opacity-50 cursor-not-allowed"
                      : "hover:bg-blue-700 transition"
                  }`}
              >
                {isConfirmLoading ? (
                  <>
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
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                      ></path>
                    </svg>
                    Processing...
                  </>
                ) : (
                  "Yes"
                )}
              </button>
              <button
                onClick={() => setShowConfirm(false)}
                disabled={isConfirmLoading}
                className={`bg-gray-200 text-gray-800 px-6 py-2 rounded-xl font-medium
                  ${
                    isConfirmLoading
                      ? "opacity-50 cursor-not-allowed"
                      : "hover:bg-gray-300 transition"
                  }`}
              >
                No
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}