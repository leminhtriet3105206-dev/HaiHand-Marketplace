// ============================================================================
// Cụm chức năng: Đánh giá & báo cáo vi phạm
// Trang "Đánh giá sản phẩm" sau khi mua: người mua chấm sao + nhận xét từng sản phẩm
// của một đơn đã hoàn thành (GET/POST /api/reviews/order/:orderId, /api/reviews).
// ============================================================================
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AppHeader } from '../../components/layout/AppHeader';
import { AppFooter } from '../../components/layout/AppFooter';
import { useToast } from '../../components/common/Toast';
import axiosClient from '../../api/axiosClient';
import { getImageUrl } from '../../utils/imageUrl';

const RATING_LABELS = { 1: 'Tệ', 2: 'Không hài lòng', 3: 'Bình thường', 4: 'Hài lòng', 5: 'Tuyệt vời' };
const QUICK_TAGS = ['Đúng mô tả', 'Chất lượng tốt', 'Đóng gói cẩn thận', 'Giao hàng nhanh', 'Shop nhiệt tình'];

function Stars({ value, onChange, size = 'text-3xl' }) {
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label="Số sao">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} sao`}
          disabled={!onChange}
          onClick={() => onChange && onChange(n)}
          className={`${size} leading-none ${n <= value ? 'text-amber-400' : 'text-stone-300'} ${onChange ? 'hover:scale-110 transition-transform' : 'cursor-default'}`}
        >
          ★
        </button>
      ))}
    </div>
  );
}

function ReviewItem({ item, orderId, canReview, onSubmitted }) {
  const toast = useToast();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);

  const addTag = (tag) => setComment((c) => (c.includes(tag) ? c : (c.trim() ? `${c.trim()}, ${tag.toLowerCase()}` : tag)));

  const submit = async () => {
    if (!comment.trim()) return toast.error('Thiếu nhận xét', 'Vui lòng viết vài dòng nhận xét về sản phẩm');
    setSending(true);
    try {
      const { data } = await axiosClient.post('/api/reviews', { orderId, productId: item.productId, rating, comment: comment.trim() });
      toast.success('Cảm ơn bạn', 'Đã gửi đánh giá!');
      onSubmitted(item.productId, { rating, comment: comment.trim(), createdAt: new Date().toISOString() }, data && data.orderReviewed);
    } catch (err) {
      toast.error('Lỗi', err.response?.data?.message || err.response?.data?.error || 'Không gửi được đánh giá');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-stone-200 p-5">
      <div className="flex gap-4">
        <Link to={`/post/${item.productId}`} className="w-20 h-20 shrink-0 rounded-xl overflow-hidden border border-stone-200 bg-stone-100">
          <img src={getImageUrl(item.image)} alt={item.name} className="w-full h-full object-cover" />
        </Link>
        <div className="min-w-0 flex-1">
          <Link to={`/post/${item.productId}`} className="font-bold text-[#1C1917] hover:text-orange-600 line-clamp-2">{item.name}</Link>
          <p className="text-xs text-stone-500 mt-1">
            x{item.quantity || 1}
            {typeof item.price === 'number' && <> · {item.price.toLocaleString('vi-VN')} đ</>}
          </p>
        </div>
      </div>

      {item.review ? (
        <div className="mt-4 p-4 bg-stone-50 rounded-xl border border-stone-100">
          <div className="flex items-center justify-between">
            <Stars value={item.review.rating} size="text-xl" />
            <span className="text-xs text-emerald-700 font-bold">Đã đánh giá</span>
          </div>
          <p className="text-sm text-stone-700 mt-2 whitespace-pre-line">{item.review.comment}</p>
        </div>
      ) : canReview ? (
        <div className="mt-4 space-y-3">
          <div className="flex items-center gap-3">
            <Stars value={rating} onChange={setRating} />
            <span className="text-sm font-bold text-amber-600">{RATING_LABELS[rating]}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {QUICK_TAGS.map((tag) => (
              <button key={tag} type="button" onClick={() => addTag(tag)} className="px-3 py-1 text-xs rounded-full border border-stone-200 bg-white hover:border-orange-400 hover:text-orange-600">
                {tag}
              </button>
            ))}
          </div>
          <textarea
            rows={3}
            maxLength={1000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Sản phẩm có đúng mô tả không? Chất lượng, đóng gói, giao hàng thế nào?"
            className="w-full px-3 py-2 border border-stone-200 rounded-xl text-sm outline-none focus:border-orange-500"
          />
          <div className="flex justify-end">
            <button type="button" disabled={sending} onClick={submit} className="px-5 py-2 text-sm font-bold text-white bg-orange-500 hover:bg-orange-600 disabled:opacity-60 rounded-xl">
              {sending ? 'Đang gửi...' : 'Gửi đánh giá'}
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-stone-500">Chưa có đánh giá cho sản phẩm này.</p>
      )}
    </div>
  );
}

export default function OrderReviewPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await axiosClient.get(`/api/reviews/order/${orderId}`);
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Không tải được đơn hàng');
    }
  }, [orderId]);

  useEffect(() => { load(); }, [load]);

  const handleSubmitted = (productId, review, orderReviewed) => {
    setData((d) => ({
      ...d,
      canReview: orderReviewed ? false : d.canReview,
      items: d.items.map((it) => (it.productId === productId ? { ...it, review } : it))
    }));
  };

  const pending = data ? data.items.filter((it) => !it.review).length : 0;

  return (
    <div className="bg-[#FFFBEB] min-h-screen text-[#1C1917]">
      <AppHeader />
      <main className="max-w-3xl mx-auto px-4 py-8 space-y-5">
        <button type="button" onClick={() => navigate('/profile?tab=orders_buy')} className="text-sm text-stone-500 hover:text-orange-600">
          ← Đơn mua của tôi
        </button>
        <div>
          <h1 className="text-2xl font-bold">Đánh giá sản phẩm</h1>
          {data && (
            <p className="text-sm text-stone-500 mt-1">
              Đơn #{String(data.order._id).substring(0, 8).toUpperCase()} · {new Date(data.order.createdAt).toLocaleDateString('vi-VN')}
            </p>
          )}
        </div>

        {error && <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-sm">{error}</div>}
        {!data && !error && <div className="text-stone-500 text-sm">Đang tải...</div>}

        {data && (
          <>
            {!data.canReview && pending > 0 && data.order.status !== 'Completed' && (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-sm">
                Bạn có thể đánh giá sau khi xác nhận đã nhận hàng.
              </div>
            )}
            {data.legacyReview && (
              <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl text-sm text-stone-600">
                Bạn đã đánh giá đơn này: {'★'.repeat(data.legacyReview.rating)} "{data.legacyReview.comment}"
              </div>
            )}
            {data.items.length === 0 && <p className="text-sm text-stone-500">Đơn hàng không có thông tin sản phẩm.</p>}
            {data.items.map((item) => (
              <ReviewItem key={item.productId} item={item} orderId={data.order._id} canReview={data.canReview} onSubmitted={handleSubmitted} />
            ))}
            {data.items.length > 0 && pending === 0 && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-sm font-medium">
                Bạn đã đánh giá tất cả sản phẩm trong đơn này. Cảm ơn bạn!
              </div>
            )}
          </>
        )}
      </main>
      <AppFooter />
    </div>
  );
}
